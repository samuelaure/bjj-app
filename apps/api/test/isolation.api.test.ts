import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginAs, ownerPool, resetData, seedGym, seedUser, startApp } from './helpers.js';

/** Isolation through the real HTTP stack: a gym A session aimed at gym B's ids. */
const owner = ownerPool();
let app: INestApplication;
let gymA: string;
let gymB: string;
let staffB: string;
let shared: string;

beforeAll(async () => {
  await resetData(owner);
  gymA = await seedGym(owner, 'gym-a');
  gymB = await seedGym(owner, 'gym-b');
  await seedUser(owner, 'admin@a.test', { gyms: [{ gymId: gymA, roles: ['admin'] }] });
  await seedUser(owner, 'admin@b.test', { gyms: [{ gymId: gymB, roles: ['admin'] }] });
  staffB = await seedUser(owner, 'reception@b.test', {
    gyms: [{ gymId: gymB, roles: ['reception'] }],
  });
  shared = await seedUser(owner, 'coach@ab.test', {
    gyms: [
      { gymId: gymA, roles: ['instructor'] },
      { gymId: gymB, roles: ['instructor'] },
    ],
  });
  app = await startApp();
});

afterAll(async () => {
  await app.close();
  await owner.end();
});

describe('gym A admin cannot reach gym B', () => {
  it('lists only gym A staff', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const res = await a.get('/api/staff').expect(200);
    const emails = (res.body as Array<{ email: string }>).map((s) => s.email).sort();
    expect(emails).toEqual(['admin@a.test', 'coach@ab.test']);
  });

  it('gets 404 (not 403) when changing roles of a gym B user', async () => {
    const a = await loginAs(app, 'admin@a.test');
    await a
      .put(`/api/staff/${staffB}/roles`)
      .send({ roles: ['admin'] })
      .expect(404);
    const { rows } = await owner.query('SELECT role FROM gym_role WHERE user_id = $1', [staffB]);
    expect(rows).toEqual([{ role: 'reception' }]);
  });

  it('gets 404 when asking for a password link for a gym B user', async () => {
    const a = await loginAs(app, 'admin@a.test');
    await a.post(`/api/staff/${staffB}/password-link`).expect(404);
  });

  it('cannot take over an account shared with gym B through a password link', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const res = await a.post(`/api/staff/${shared}/password-link`).expect(409);
    expect(res.body).toEqual({ error: { code: 'staff.password_link_not_allowed' } });
  });

  it('cannot pick gym B at login', async () => {
    const res = await (
      await import('supertest')
    )
      .default(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'admin@a.test', password: 'correct-horse-battery', gymId: gymB });
    expect(res.status).toBe(403);
  });

  it('cannot switch into gym B', async () => {
    const a = await loginAs(app, 'admin@a.test');
    await a.post('/api/auth/switch-gym').send({ gymId: gymB }).expect(403);
  });

  it('cannot use platform routes', async () => {
    const a = await loginAs(app, 'admin@a.test');
    await a.get('/api/platform/gyms').expect(403);
  });
});

describe('a user in two gyms', () => {
  it('is asked to choose, and each session sees only its gym', async () => {
    const res = await (
      await import('supertest')
    )
      .default(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'coach@ab.test', password: 'correct-horse-battery' })
      .expect(200);
    expect(res.body.status).toBe('choose_gym');

    const inA = await loginAs(app, 'coach@ab.test', gymA);
    const me = await inA.get('/api/auth/me').expect(200);
    expect(me.body.gym.id).toBe(gymA);
    // Instructor, not admin: staff management is closed to them in either gym.
    await inA.get('/api/staff').expect(403);

    const switched = await inA.post('/api/auth/switch-gym').send({ gymId: gymB }).expect(200);
    expect(switched.body.gym.id).toBe(gymB);
  });
});
