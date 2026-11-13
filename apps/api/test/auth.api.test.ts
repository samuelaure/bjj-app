import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loginAs, ownerPool, PASSWORD, resetData, seedGym, seedUser, startApp } from './helpers.js';

const owner = ownerPool();
let app: INestApplication;
let gym: string;

beforeAll(async () => {
  app = await startApp();
});
beforeEach(async () => {
  await resetData(owner);
  gym = await seedGym(owner, 'demo');
  await seedUser(owner, 'admin@demo.test', { gyms: [{ gymId: gym, roles: ['admin'] }] });
});
afterAll(async () => {
  await app.close();
  await owner.end();
});

const http = () => request(app.getHttpServer());

describe('login', () => {
  it('sets an httpOnly session cookie and stores only its hash', async () => {
    const res = await http()
      .post('/api/auth/login')
      .send({ email: 'ADMIN@demo.test', password: PASSWORD })
      .expect(200);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/bjj_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const token = /bjj_session=([^;]+)/.exec(cookie)![1]!;
    const { rows } = await owner.query('SELECT token_hash FROM auth_session');
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).not.toContain(token);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await http()
      .post('/api/auth/login')
      .send({ email: 'admin@demo.test', password: 'nope' });
    const unknown = await http()
      .post('/api/auth/login')
      .send({ email: 'ghost@demo.test', password: 'nope' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('locks an account after 5 failures, even with the right password', async () => {
    for (let i = 0; i < 5; i++) {
      await http()
        .post('/api/auth/login')
        .send({ email: 'admin@demo.test', password: 'nope' })
        .expect(401);
    }
    const res = await http()
      .post('/api/auth/login')
      .send({ email: 'admin@demo.test', password: PASSWORD });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('auth.locked');
  });

  it('refuses a disabled account', async () => {
    await owner.query(`UPDATE user_account SET status = 'disabled'`);
    await http()
      .post('/api/auth/login')
      .send({ email: 'admin@demo.test', password: PASSWORD })
      .expect(401);
  });
});

describe('sessions', () => {
  it('rejects requests without a session', async () => {
    await http().get('/api/auth/me').expect(401);
  });

  it('stops working after logout', async () => {
    const agent = await loginAs(app, 'admin@demo.test');
    await agent.get('/api/auth/me').expect(200);
    await agent.post('/api/auth/logout').expect(204);
    await agent.get('/api/auth/me').expect(401);
  });

  it('dies when the user loses every role in the gym', async () => {
    const agent = await loginAs(app, 'admin@demo.test');
    await owner.query('DELETE FROM gym_role');
    await agent.get('/api/auth/me').expect(401);
  });

  it('dies when the gym is suspended', async () => {
    const agent = await loginAs(app, 'admin@demo.test');
    await owner.query(`UPDATE gym SET status = 'suspended'`);
    await agent.get('/api/auth/me').expect(401);
  });

  it('rejects cross-site POSTs (CSRF origin check)', async () => {
    const agent = await loginAs(app, 'admin@demo.test');
    const res = await agent
      .post('/api/auth/logout')
      .set('Origin', 'https://evil.example')
      .expect(403);
    expect(res.body.error.code).toBe('auth.bad_origin');
    await agent.post('/api/auth/logout').set('Origin', 'http://localhost:5173').expect(204);
  });
});

describe('password links and staff', () => {
  it('creates staff with a single-use setup link that leads to a working login', async () => {
    const admin = await loginAs(app, 'admin@demo.test');
    const created = await admin
      .post('/api/staff')
      .send({ email: 'recepcion@demo.test', displayName: 'Recepción Peña', roles: ['reception'] })
      .expect(201);
    const token = new URL(created.body.url).searchParams.get('token')!;

    await http()
      .post('/api/auth/password/complete')
      .send({ token, password: 'a-new-password-1' })
      .expect(204);
    await http()
      .post('/api/auth/password/complete')
      .send({ token, password: 'another-pass-2' })
      .expect(400);

    const login = await http()
      .post('/api/auth/login')
      .send({ email: 'recepcion@demo.test', password: 'a-new-password-1' })
      .expect(200);
    expect(login.body.me.user.displayName).toBe('Recepción Peña');
    expect(login.body.me.gym.roles).toEqual(['reception']);

    // Reception is not admin: no staff management.
    const reception = request.agent(app.getHttpServer());
    await reception
      .post('/api/auth/login')
      .send({ email: 'recepcion@demo.test', password: 'a-new-password-1' });
    await reception.get('/api/staff').expect(403);

    const audit = await owner.query(`SELECT entity, action FROM audit_log ORDER BY at`);
    expect(audit.rows).toEqual([{ entity: 'gym_role', action: 'grant' }]);
  });

  it('a password reset logs out existing sessions', async () => {
    const admin = await loginAs(app, 'admin@demo.test');
    const staffId = await seedUser(owner, 'coach@demo.test', {
      gyms: [{ gymId: gym, roles: ['instructor'] }],
    });
    const coach = await loginAs(app, 'coach@demo.test');
    const link = await admin.post(`/api/staff/${staffId}/password-link`).expect(201);
    const token = new URL(link.body.url).searchParams.get('token')!;
    await http()
      .post('/api/auth/password/complete')
      .send({ token, password: 'brand-new-pass-1' })
      .expect(204);
    await coach.get('/api/auth/me').expect(401);
  });

  it('an admin cannot remove their own admin role', async () => {
    const admin = await loginAs(app, 'admin@demo.test');
    const me = await admin.get('/api/auth/me');
    await admin
      .put(`/api/staff/${me.body.user.id}/roles`)
      .send({ roles: ['reception'] })
      .expect(409);
  });

  it('rejects invalid input with a validation error code', async () => {
    const admin = await loginAs(app, 'admin@demo.test');
    const res = await admin
      .post('/api/staff')
      .send({ email: 'not-an-email', roles: [] })
      .expect(400);
    expect(res.body.error.code).toBe('validation');
  });
});

describe('platform', () => {
  it('creates a gym with its admin atomically, audited inside the new gym', async () => {
    await seedUser(owner, 'samuel@platform.test', { platformAdmin: true });
    const sa = await loginAs(app, 'samuel@platform.test');
    const res = await sa
      .post('/api/platform/gyms')
      .send({
        name: 'Academia Nueva',
        slug: 'nueva',
        admin: { email: 'owner@nueva.test', displayName: 'Dueña' },
      })
      .expect(201);
    expect(res.body.adminSetupUrl).toMatch(/set-password\?token=/);
    const audit = await owner.query(`SELECT gym_id, entity FROM audit_log ORDER BY at`);
    expect(audit.rows).toEqual([
      { gym_id: res.body.gym.id, entity: 'gym' },
      { gym_id: res.body.gym.id, entity: 'gym_role' },
    ]);

    await sa
      .post('/api/platform/gyms')
      .send({ name: 'Otra', slug: 'nueva', admin: { email: 'x@y.test', displayName: 'X' } })
      .expect(409);
  });
});
