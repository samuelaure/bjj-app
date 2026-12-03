import type { INestApplication } from '@nestjs/common';
import type {
  GymSettings,
  MeResponse,
  Member,
  PaymentMethod,
  PortalView,
  Profile,
  StaffMember,
} from '@bjj/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginAs, ownerPool, PASSWORD, resetData, seedGym, seedUser, startApp } from './helpers.js';

/** Fixes from the first walkthrough with the gym (2026-12-02), through HTTP and RLS. */
const owner = ownerPool();
let app: INestApplication;
let gymA: string;
let gymB: string;
let cash: string;
let bizum: string;

const adult = {
  kind: 'adult',
  firstName: 'Rosa',
  lastName: 'Llinares',
  phone: '',
  email: '',
  birthDate: '',
  belt: 'blue',
  stripes: 3,
  planId: null,
  guardian: null,
};

beforeAll(async () => {
  await resetData(owner);
  gymA = await seedGym(owner, 'gym-a');
  gymB = await seedGym(owner, 'gym-b');
  await seedUser(owner, 'admin@a.test', { gyms: [{ gymId: gymA, roles: ['admin'] }] });
  await seedUser(owner, 'coach@a.test', { gyms: [{ gymId: gymA, roles: ['instructor'] }] });
  await seedUser(owner, 'shared@a.test', {
    gyms: [
      { gymId: gymA, roles: ['reception'] },
      { gymId: gymB, roles: ['reception'] },
    ],
  });
  const method = async (name: string, kind: string) =>
    (
      await owner.query<{ id: string }>(
        `INSERT INTO payment_method (gym_id, name, kind, updated_at) VALUES ($1, $2, $3, now()) RETURNING id`,
        [gymA, name, kind],
      )
    ).rows[0]!.id;
  cash = await method('Efectivo', 'cash');
  bizum = await method('Bizum', 'bizum');
  app = await startApp();
});

afterAll(async () => {
  await app.close();
  await owner.end();
});

/** Creates portal access for a member and gives the new login the suite's password. */
async function portalLogin(personId: string, email: string) {
  const a = await loginAs(app, 'admin@a.test');
  await a.post(`/api/members/${personId}/portal-access`).send({ email }).expect(201);
  await owner.query(
    `UPDATE user_account SET password_hash =
       (SELECT password_hash FROM user_account WHERE email = 'admin@a.test') WHERE email = $1`,
    [email],
  );
  return loginAs(app, email);
}

describe('one e-mail per member', () => {
  it('keeps the e-mail given in "create access" on the record, and edits move the login', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const m = (await a.post('/api/members').send(adult).expect(201)).body as Member;
    expect(m.email).toBeNull();
    await portalLogin(m.id, 'rosa@a.test');
    const after = (await a.get(`/api/members/${m.id}`).expect(200)).body as Member;
    expect(after).toMatchObject({ email: 'rosa@a.test', hasPortal: true });

    await a
      .put(`/api/members/${m.id}`)
      .send({ ...adult, email: 'rosa.nueva@a.test' })
      .expect(200);
    await loginAs(app, 'rosa.nueva@a.test');
  });
});

describe('member portal', () => {
  it('shows belt and lets a member without a plan report cash without a receipt', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const m = (
      await a
        .post('/api/members')
        .send({ ...adult, firstName: 'Pau' })
        .expect(201)
    ).body as Member;
    const p = await portalLogin(m.id, 'pau@a.test');
    const view = (await p.get('/api/portal').expect(200)).body as PortalView;
    expect(view.people[0]).toMatchObject({ belt: 'blue', stripes: 3, planName: null });
    expect(view.methods.map((x) => x.kind).sort()).toEqual(['bizum', 'cash']);

    await p
      .post('/api/portal/reports')
      .field('personId', m.id)
      .field('methodId', cash)
      .field('amountCents', '5500')
      .expect(201);
    // Anything but cash still needs the receipt.
    await p
      .post('/api/portal/reports')
      .field('personId', m.id)
      .field('methodId', bizum)
      .field('amountCents', '5500')
      .expect(400);
  });

  it('lets a member edit their profile and change their password', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const m = (
      await a
        .post('/api/members')
        .send({ ...adult, firstName: 'Nil' })
        .expect(201)
    ).body as Member;
    const p = await portalLogin(m.id, 'nil@a.test');
    const saved = (
      await p
        .put('/api/portal/profile')
        .send({ firstName: 'Nil', lastName: 'Sala', email: 'nil.sala@a.test', phone: '611222333' })
        .expect(200)
    ).body as Profile;
    expect(saved).toMatchObject({ lastName: 'Sala', email: 'nil.sala@a.test' });
    const record = (await a.get(`/api/members/${m.id}`).expect(200)).body as Member;
    expect(record).toMatchObject({
      lastName: 'Sala',
      email: 'nil.sala@a.test',
      phone: '611222333',
    });

    await p
      .post('/api/auth/password/change')
      .send({ current: 'wrong-password', password: 'a-brand-new-password' })
      .expect(400);
    await p
      .post('/api/auth/password/change')
      .send({ current: PASSWORD, password: 'a-brand-new-password' })
      .expect(204);
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'nil.sala@a.test', password: 'a-brand-new-password' });
    expect(res.status).toBe(200);
  });
});

describe('settings', () => {
  it('stores gym values and method details entered by the admin only', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const g = (
      await a
        .put('/api/settings/gym')
        .send({
          name: 'Mi Academia',
          insuranceCents: 3500,
          registrationCents: null,
          graceDays: 5,
          dueSoonDays: 7,
          inactiveAfterDays: 60,
        })
        .expect(200)
    ).body as GymSettings;
    expect(g).toEqual({
      name: 'Mi Academia',
      insuranceCents: 3500,
      registrationCents: null,
      graceDays: 5,
      dueSoonDays: 7,
      inactiveAfterDays: 60,
    });
    const m = (
      await a
        .put(`/api/payment-methods/${bizum}`)
        .send({ name: 'Bizum', kind: 'bizum', details: { phone: '600111222' } })
        .expect(200)
    ).body as PaymentMethod;
    expect(m.details).toMatchObject({ phone: '600111222' });
    const c = await loginAs(app, 'coach@a.test');
    await c
      .put('/api/settings/gym')
      .send({
        name: 'X',
        insuranceCents: null,
        registrationCents: null,
        graceDays: 5,
        dueSoonDays: 7,
        inactiveAfterDays: 60,
      })
      .expect(403);
  });
});

describe('staff', () => {
  it('edits name and roles, and removes someone from the team', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const coach = ((await a.get('/api/staff').expect(200)).body as StaffMember[]).find(
      (s) => s.email === 'coach@a.test',
    )!;
    await a
      .put(`/api/staff/${coach.userId}`)
      .send({ displayName: 'Coach Uno', roles: ['instructor', 'reception'] })
      .expect(204);
    let list = (await a.get('/api/staff').expect(200)).body as StaffMember[];
    expect(list.find((s) => s.userId === coach.userId)).toMatchObject({
      displayName: 'Coach Uno',
      roles: expect.arrayContaining(['instructor', 'reception']),
    });
    await a
      .put(`/api/staff/${coach.userId}`)
      .send({ displayName: 'Coach Uno', roles: [] })
      .expect(204);
    list = (await a.get('/api/staff').expect(200)).body as StaffMember[];
    expect(list.some((s) => s.userId === coach.userId)).toBe(false);
  });

  it('cannot rename an account that also belongs to another gym', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const shared = ((await a.get('/api/staff').expect(200)).body as StaffMember[]).find(
      (s) => s.email === 'shared@a.test',
    )!;
    const res = await a
      .put(`/api/staff/${shared.userId}`)
      .send({ displayName: 'Renamed', roles: ['reception'] });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});

describe('view as member', () => {
  it('staff without a record are offered one; with it the session acts as that member only', async () => {
    const a = await loginAs(app, 'admin@a.test');
    let me = (await a.get('/api/auth/me').expect(200)).body as MeResponse;
    expect(me).toMatchObject({ staff: true, hasMemberRecord: false, viewingAsMember: false });
    await a.post('/api/auth/view-as-member').send({ on: true }).expect(409);
    await a
      .post('/api/auth/member-record')
      .send({ firstName: 'Ada', lastName: 'Admin' })
      .expect(204);

    me = (await a.post('/api/auth/view-as-member').send({ on: true }).expect(200))
      .body as MeResponse;
    expect(me).toMatchObject({ viewingAsMember: true, hasMemberRecord: true });
    expect(me.gym!.roles).toEqual(['member']);
    // The real member view: portal works, staff routes do not.
    const portal = (await a.get('/api/portal').expect(200)).body as PortalView;
    expect(portal.people.map((p) => p.firstName)).toEqual(['Ada']);
    await a.get('/api/members').expect(403);

    me = (await a.post('/api/auth/view-as-member').send({ on: false }).expect(200))
      .body as MeResponse;
    expect(me.gym!.roles).toContain('admin');
    await a.get('/api/members').expect(200);
  });
});
