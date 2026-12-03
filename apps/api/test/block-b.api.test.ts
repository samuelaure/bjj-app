import type { INestApplication } from '@nestjs/common';
import type { DeskStatus, FinanceSummary, GymSettings, Member, PaymentRow } from '@bjj/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMonths } from '../src/common/billing.js';
import { gymDay } from '../src/common/gym-clock.js';
import { loginAs, ownerPool, resetData, seedGym, seedUser, startApp } from './helpers.js';

/** Billing rules agreed with the gym on 2026-12-02, through HTTP and RLS. */
const owner = ownerPool();
let app: INestApplication;
let gymA: string;
let plan: string;
let cash: string;
const today = gymDay('Europe/Madrid');

const adult = (firstName: string) => ({
  kind: 'adult',
  firstName,
  lastName: 'Prueba',
  phone: '',
  email: '',
  birthDate: '',
  belt: 'white',
  stripes: 0,
  planId: plan,
  billingDay: 1,
  guardian: null,
});

beforeAll(async () => {
  await resetData(owner);
  gymA = await seedGym(owner, 'gym-a');
  await seedUser(owner, 'admin@a.test', { gyms: [{ gymId: gymA, roles: ['admin'] }] });
  plan = (
    await owner.query<{ id: string }>(
      `INSERT INTO membership_plan (gym_id, name, fee_cents, updated_at) VALUES ($1, 'Mensual', 5000, now()) RETURNING id`,
      [gymA],
    )
  ).rows[0]!.id;
  cash = (
    await owner.query<{ id: string }>(
      `INSERT INTO payment_method (gym_id, name, kind, updated_at) VALUES ($1, 'Efectivo', 'cash', now()) RETURNING id`,
      [gymA],
    )
  ).rows[0]!.id;
  app = await startApp();
});

afterAll(async () => {
  await app.close();
  await owner.end();
});

async function memberJoined(firstName: string, monthsAgo: number) {
  const a = await loginAs(app, 'admin@a.test');
  const m = (await a.post('/api/members').send(adult(firstName)).expect(201)).body as Member;
  await owner.query(`UPDATE person SET joined_on = $2::date WHERE id = $1`, [
    m.id,
    `${addMonths(today.month, -monthsAgo)}-01`,
  ]);
  return m.id;
}

const entry = async (id: string) => {
  const a = await loginAs(app, 'admin@a.test');
  return ((await a.get('/api/payments').expect(200)).body as DeskStatus).entries.find(
    (e) => e.personId === id,
  )!;
};

describe('billing rules', () => {
  it('turns inactive after the configured days late', async () => {
    const id = await memberJoined('Inés', 4);
    expect((await entry(id)).status).toBe('inactive');
    const a = await loginAs(app, 'admin@a.test');
    const g = (await a.get('/api/settings/gym').expect(200)).body as GymSettings;
    expect(g).toMatchObject({ graceDays: 5, dueSoonDays: 7, inactiveAfterDays: 60 });
    await a
      .put('/api/settings/gym')
      .send({ ...g, inactiveAfterDays: 200 })
      .expect(200);
    expect((await entry(id)).status).toBe('overdue');
    await a.put('/api/settings/gym').send(g).expect(200);
  });

  it('charges several periods at once and one-off concepts alongside', async () => {
    const id = await memberJoined('Óliver', 0);
    const a = await loginAs(app, 'admin@a.test');
    const p = (
      await a
        .post('/api/payments')
        .send({ personId: id, methodId: cash, amountCents: 15000, periods: 3 })
        .expect(201)
    ).body as PaymentRow;
    expect(p).toMatchObject({ month: today.month, monthsCovered: 3, concept: 'membership' });
    // Insurance the same month is not a double membership charge.
    await a
      .post('/api/payments')
      .send({ personId: id, methodId: cash, amountCents: 3500, concept: 'insurance' })
      .expect(201);
    const e = await entry(id);
    expect(e.nextDue!.slice(0, 7)).toBe(addMonths(today.month, 3));
  });

  it('reactivates: billing restarts today, unpaid months recorded as not charged', async () => {
    const id = await memberJoined('Bruno', 3);
    const a = await loginAs(app, 'admin@a.test');
    await a
      .post(`/api/payments/person/${id}/reactivate`)
      .send({ reason: 'Volvió tras una lesión' })
      .expect(204);
    const e = await entry(id);
    expect(e.nextDue).toBe(
      `${today.month}-${String(Math.min(28, Number(today.date.slice(8)))).padStart(2, '0')}`,
    );
    expect(e.status).toBe('pending');
    const history = (await a.get(`/api/payments/person/${id}`).expect(200)).body as PaymentRow[];
    expect(history).toEqual([
      expect.objectContaining({
        kind: 'waiver',
        month: addMonths(today.month, -3),
        monthsCovered: 3,
        amountCents: 0,
        reason: 'Volvió tras una lesión',
      }),
    ]);
  });

  it('pauses whole months, refuses pausing the past, and a voided pause stops counting', async () => {
    const id = await memberJoined('Carla', 0);
    const a = await loginAs(app, 'admin@a.test');
    await a
      .post('/api/payments')
      .send({ personId: id, methodId: cash, amountCents: 5000 })
      .expect(201);
    await a
      .post(`/api/payments/person/${id}/pause`)
      .send({ from: addMonths(today.month, -1), months: 1, reason: 'x' })
      .expect(400);
    await a
      .post(`/api/payments/person/${id}/pause`)
      .send({ from: addMonths(today.month, 1), months: 2, reason: 'Viaje' })
      .expect(204);
    expect((await entry(id)).nextDue!.slice(0, 7)).toBe(addMonths(today.month, 3));
    const pause = (
      (await a.get(`/api/payments/person/${id}`).expect(200)).body as PaymentRow[]
    ).find((r) => r.kind === 'pause')!;
    await a
      .post(`/api/payments/adjustments/${pause.id}/void`)
      .send({ reason: 'Error' })
      .expect(204);
    expect((await entry(id)).nextDue!.slice(0, 7)).toBe(addMonths(today.month, 1));
  });
});

describe('plans, insurance and registration', () => {
  it('shows insurance and registration as due until paid, renewing yearly', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const g = (await a.get('/api/settings/gym').expect(200)).body as GymSettings;
    await a
      .put('/api/settings/gym')
      .send({ ...g, insuranceCents: 3500, registrationCents: 2000 })
      .expect(200);
    const id = await memberJoined('Sara', 2);
    let m = (await a.get(`/api/members/${id}`).expect(200)).body as Member;
    expect(m.extras).toEqual({ insurance: { status: 'due', renewsOn: null }, registration: 'due' });
    for (const concept of ['insurance', 'registration']) {
      await a
        .post('/api/payments')
        .send({ personId: id, methodId: cash, amountCents: 100, concept })
        .expect(201);
    }
    m = (await a.get(`/api/members/${id}`).expect(200)).body as Member;
    expect(m.extras.insurance.status).toBe('paid');
    expect(m.extras.insurance.renewsOn!.slice(5)).toBe(`${addMonths(today.month, -2).slice(5)}-01`);
    expect(m.extras.registration).toBe('paid');
  });

  it('member asks to change plan; desk approves it from the next unpaid period', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const quarterly = (
      await a
        .post('/api/plans')
        .send({ name: 'Trimestral', feeCents: 14000, periodMonths: 3, minCommitmentMonths: 6 })
        .expect(201)
    ).body as { id: string };
    const id = await memberJoined('Hugo', 0);
    const login = await seedUser(owner, 'hugo@a.test', {
      gyms: [{ gymId: gymA, roles: ['member'] }],
    });
    await owner.query(`UPDATE person SET user_id = $2 WHERE id = $1`, [id, login]);
    const h = await loginAs(app, 'hugo@a.test');
    await h.post('/api/portal/plan-change').send({ personId: id, toPlanId: plan }).expect(400);
    await h
      .post('/api/portal/plan-change')
      .send({ personId: id, toPlanId: quarterly.id })
      .expect(204);
    await h
      .post('/api/portal/plan-change')
      .send({ personId: id, toPlanId: quarterly.id })
      .expect(409);

    const pending = (await a.get('/api/plan-changes').expect(200)).body as Array<{ id: string }>;
    expect(pending).toHaveLength(1);
    await a.post(`/api/plan-changes/${pending[0]!.id}/approve`).expect(204);
    const m = (await a.get(`/api/members/${id}`).expect(200)).body as Member;
    expect(m.planName).toBe('Trimestral');
    expect(m.commitmentEndsOn).not.toBeNull();
  });
});

describe('membership state machine', () => {
  it('active → paused → resumed, each transition in the member history', async () => {
    const id = await memberJoined('Tomás', 0);
    const a = await loginAs(app, 'admin@a.test');
    await a
      .post('/api/payments')
      .send({ personId: id, methodId: cash, amountCents: 5000 })
      .expect(201);
    let m = (await a.get(`/api/members/${id}`).expect(200)).body as Member;
    expect(m.membershipState).toBe('active');
    await a.post(`/api/payments/person/${id}/resume`).expect(400);
    await a
      .post(`/api/payments/person/${id}/pause`)
      .send({ from: today.month, months: 2, reason: 'Lesión de rodilla' })
      .expect(204);
    m = (await a.get(`/api/members/${id}`).expect(200)).body as Member;
    expect(m).toMatchObject({
      membershipState: 'paused',
      pause: { from: today.month, until: addMonths(today.month, 1) },
    });
    await a.post(`/api/payments/person/${id}/resume`).expect(204);
    m = (await a.get(`/api/members/${id}`).expect(200)).body as Member;
    expect(m.membershipState).toBe('active');
    expect(m.pause).toBeNull();
    const history = (await a.get(`/api/members/${id}/history`).expect(200)).body as Array<{
      action: string;
      detail: string | null;
    }>;
    expect(history.map((h) => h.action).slice(0, 2)).toEqual(['resume', 'pause']);
    expect(history[1]!.detail).toBe('Lesión de rodilla');
    await a.post(`/api/members/${id}/archive`).expect(201);
    m = (await a.get(`/api/members/${id}`).expect(200)).body as Member;
    expect(m.membershipState).toBe('left');
  });
});

describe('finance panel', () => {
  it('normalises periods to a month and computes the late rate from history', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const before = (await a.get('/api/finance').expect(200)).body as FinanceSummary;
    // A member on the monthly plan who paid the last two months: one on time, one 10 days late.
    const id = await memberJoined('Nora', 4);
    await owner.query(
      `INSERT INTO payment (gym_id, person_id, period, amount_cents, paid_on, recorded_by, method_id)
       SELECT $1, $2, $3::date, 5000, $4::date, u.id, $5 FROM user_account u WHERE u.email = 'admin@a.test'`,
      [gymA, id, `${addMonths(today.month, -2)}-01`, `${addMonths(today.month, -2)}-01`, cash],
    );
    await owner.query(
      `INSERT INTO payment (gym_id, person_id, period, amount_cents, paid_on, recorded_by, method_id)
       SELECT $1, $2, $3::date, 5000, $4::date, u.id, $5 FROM user_account u WHERE u.email = 'admin@a.test'`,
      [gymA, id, `${addMonths(today.month, -1)}-01`, `${addMonths(today.month, -1)}-11`, cash],
    );
    const f = (await a.get('/api/finance').expect(200)).body as FinanceSummary;
    expect(f.monthsOfData).toBeGreaterThanOrEqual(2);
    expect(f.lateRate).toBeGreaterThan(0);
    expect(f.estimate).toBe(true);
    expect(f.projection).toHaveLength(3);
    expect(f.expectedMonthlyCents).toBeGreaterThanOrEqual(before.expectedMonthlyCents);
    // Quarterly plans count a third of their fee per month.
    for (const p of f.byPlan) expect(p.monthlyCents % 1).toBe(0);
    const c = await seedUser(owner, 'desk@a.test', {
      gyms: [{ gymId: gymA, roles: ['reception'] }],
    });
    expect(c).toBeTruthy();
    const d = await loginAs(app, 'desk@a.test');
    await d.get('/api/finance').expect(403);
  });
});
