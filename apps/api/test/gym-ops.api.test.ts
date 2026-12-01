import type { INestApplication } from '@nestjs/common';
import type { ClassRoster, DashboardSummary, Member, MonthStatus, TodayClasses } from '@bjj/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gymDay } from '../src/common/gym-clock.js';
import { loginAs, ownerPool, resetData, seedGym, seedUser, startApp } from './helpers.js';

/** Members, attendance and payments through the real HTTP stack and the RLS-restricted role. */
const owner = ownerPool();
let app: INestApplication;
let gymA: string;
let gymB: string;
let planA: string;
let adultClassToday: string;
let kidsClassToday: string;
const today = gymDay('Europe/Madrid');

const adult = {
  kind: 'adult',
  firstName: 'Lucía',
  lastName: 'Ferrer Soler',
  phone: '600000001',
  email: 'LUCIA@example.test',
  birthDate: '',
  belt: 'blue',
  stripes: 2,
  planId: null as string | null,
  guardian: null,
};

const kid = {
  kind: 'kid',
  firstName: 'Mateo',
  lastName: 'Ruiz Pastor',
  phone: '',
  email: '',
  birthDate: '2017-04-09',
  belt: 'grey',
  stripes: 1,
  planId: null as string | null,
  guardian: { firstName: 'Elena', lastName: 'Pastor', phone: '600000002', email: '' },
};

beforeAll(async () => {
  await resetData(owner);
  gymA = await seedGym(owner, 'gym-a');
  gymB = await seedGym(owner, 'gym-b');
  await seedUser(owner, 'admin@a.test', { gyms: [{ gymId: gymA, roles: ['admin'] }] });
  await seedUser(owner, 'coach@a.test', { gyms: [{ gymId: gymA, roles: ['instructor'] }] });
  await seedUser(owner, 'admin@b.test', { gyms: [{ gymId: gymB, roles: ['admin'] }] });
  planA = (
    await owner.query<{ id: string }>(
      `INSERT INTO membership_plan (gym_id, name, monthly_fee_cents, updated_at)
       VALUES ($1, 'Adultos', 5500, now()) RETURNING id`,
      [gymA],
    )
  ).rows[0]!.id;
  const cls = async (name: string, audience: string) =>
    (
      await owner.query<{ id: string }>(
        `INSERT INTO class_schedule (gym_id, name, audience, weekday, start_minute, end_minute, updated_at)
         VALUES ($1, $2, $3, $4, 1170, 1230, now()) RETURNING id`,
        [gymA, name, audience, today.weekday],
      )
    ).rows[0]!.id;
  adultClassToday = await cls('Adultos', 'adults');
  kidsClassToday = await cls('Kids', 'kids');
  app = await startApp();
});

afterAll(async () => {
  await app.close();
  await owner.end();
});

describe('members', () => {
  let adultId: string;
  let kidId: string;

  it('creates an adult and a kid with a guardian, normalising empty fields', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const res = await a
      .post('/api/members')
      .send({ ...adult, planId: planA })
      .expect(201);
    const m = res.body as Member;
    adultId = m.id;
    expect(m).toMatchObject({
      email: 'lucia@example.test',
      birthDate: null,
      planName: 'Adultos',
      paymentStatus: 'pending',
      guardian: null,
    });

    const k = (await a.post('/api/members').send(kid).expect(201)).body as Member;
    kidId = k.id;
    expect(k.guardian).toMatchObject({ firstName: 'Elena', phone: '600000002', email: null });
    expect(k).toMatchObject({ phone: null, birthDate: '2017-04-09', paymentStatus: 'no_plan' });
  });

  it('rejects a kid without a guardian and a belt from the other progression', async () => {
    const a = await loginAs(app, 'admin@a.test');
    await a
      .post('/api/members')
      .send({ ...kid, guardian: null })
      .expect(400);
    await a
      .post('/api/members')
      .send({ ...adult, belt: 'grey' })
      .expect(400);
    await a
      .post('/api/members')
      .send({ ...kid, belt: 'purple' })
      .expect(400);
  });

  it('lists members only, never guardians', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const list = (await a.get('/api/members').expect(200)).body as Member[];
    expect(list.map((m) => m.firstName).sort()).toEqual(['Lucía', 'Mateo']);
  });

  it('updates a kid and their guardian in place', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const before = (await a.get(`/api/members/${kidId}`).expect(200)).body as Member;
    const res = await a
      .put(`/api/members/${kidId}`)
      .send({ ...kid, belt: 'yellow', guardian: { ...kid.guardian, phone: '611111111' } })
      .expect(200);
    const after = res.body as Member;
    expect(after.belt).toBe('yellow');
    expect(after.guardian?.id).toBe(before.guardian?.id);
    expect(after.guardian?.phone).toBe('611111111');
  });

  it('lets instructors read but not write', async () => {
    const c = await loginAs(app, 'coach@a.test');
    await c.get('/api/members').expect(200);
    await c.post('/api/members').send(adult).expect(403);
    await c.put(`/api/members/${adultId}`).send(adult).expect(403);
  });

  it('keeps gym B out of gym A members (404, not 403)', async () => {
    const b = await loginAs(app, 'admin@b.test');
    expect((await b.get('/api/members').expect(200)).body).toEqual([]);
    await b.get(`/api/members/${adultId}`).expect(404);
    await b.put(`/api/members/${adultId}`).send(adult).expect(404);
    // Gym A's plan id is invisible to gym B: refused as a client error, not a crash.
    const res = await b
      .post('/api/members')
      .send({ ...adult, planId: planA })
      .expect(400);
    expect(res.body.error.code).toBe('members.invalid_plan');
    const { rows } = await owner.query('SELECT count(*)::int AS n FROM person WHERE gym_id = $1', [
      gymB,
    ]);
    expect(rows[0].n).toBe(0);
  });
});

describe('attendance', () => {
  it("lists today's classes and offers each class its own audience", async () => {
    const c = await loginAs(app, 'coach@a.test');
    const day = (await c.get('/api/classes').expect(200)).body as TodayClasses;
    expect(day.date).toBe(today.date);
    expect(day.classes.map((s) => s.name).sort()).toEqual(['Adultos', 'Kids']);

    const adults = (
      await c.get(`/api/classes/${adultClassToday}/roster?date=${today.date}`).expect(200)
    ).body as ClassRoster;
    expect(adults.entries.map((e) => e.firstName)).toEqual(['Lucía']);
    const kids = (
      await c.get(`/api/classes/${kidsClassToday}/roster?date=${today.date}`).expect(200)
    ).body as ClassRoster;
    expect(kids.entries.map((e) => e.firstName)).toEqual(['Mateo']);
  });

  it('marks and unmarks idempotently, keeping one row', async () => {
    const c = await loginAs(app, 'coach@a.test');
    const roster = (
      await c.get(`/api/classes/${adultClassToday}/roster?date=${today.date}`).expect(200)
    ).body as ClassRoster;
    const personId = roster.entries[0]!.personId;
    const url = `/api/classes/${adultClassToday}/attendance/${personId}`;

    await c.put(url).send({ date: today.date, present: true }).expect(204);
    await c.put(url).send({ date: today.date, present: true }).expect(204);
    let after = (await c.get(`/api/classes/${adultClassToday}/roster?date=${today.date}`))
      .body as ClassRoster;
    expect(after.entries[0]!.present).toBe(true);
    expect(after.session.presentCount).toBe(1);

    await c.put(url).send({ date: today.date, present: false }).expect(204);
    after = (await c.get(`/api/classes/${adultClassToday}/roster?date=${today.date}`))
      .body as ClassRoster;
    expect(after.entries[0]!.present).toBe(false);

    const { rows } = await owner.query(
      'SELECT count(*)::int AS n FROM attendance WHERE person_id = $1',
      [personId],
    );
    expect(rows[0].n).toBe(1);
  });

  it('refuses future dates and dates the class does not run on', async () => {
    const c = await loginAs(app, 'coach@a.test');
    const future = new Date(Date.now() + 8 * 86_400_000).toISOString().slice(0, 10);
    await c.get(`/api/classes/${adultClassToday}/roster?date=${future}`).expect(400);
    const lastWeekOtherDay = new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10);
    await c.get(`/api/classes/${adultClassToday}/roster?date=${lastWeekOtherDay}`).expect(404);
  });

  it('keeps gym B out of gym A classes', async () => {
    const b = await loginAs(app, 'admin@b.test');
    expect(((await b.get('/api/classes').expect(200)).body as TodayClasses).classes).toEqual([]);
    await b.get(`/api/classes/${adultClassToday}/roster?date=${today.date}`).expect(404);
  });
});

describe('payments', () => {
  it('moves a member from pending to paid and back when voided', async () => {
    const a = await loginAs(app, 'admin@a.test');
    let status = (await a.get('/api/payments').expect(200)).body as MonthStatus;
    expect(status).toMatchObject({ month: today.month, isCurrent: true });
    const lucia = status.entries.find((e) => e.firstName === 'Lucía')!;
    expect(lucia).toMatchObject({ status: 'pending', monthlyFeeCents: 5500 });

    const paid = await a
      .post('/api/payments')
      .send({ personId: lucia.personId, month: today.month, amountCents: 5500 })
      .expect(201);
    expect(paid.body).toMatchObject({ month: today.month, paidOn: today.date });

    // A double tap must not record twice.
    await a
      .post('/api/payments')
      .send({ personId: lucia.personId, month: today.month, amountCents: 5500 })
      .expect(409);

    const members = (await a.get('/api/members').expect(200)).body as Member[];
    expect(members.find((m) => m.id === lucia.personId)!.paymentStatus).toBe('paid');

    await a
      .post(`/api/payments/${paid.body.id}/void`)
      .send({ reason: 'Cobrado al alumno equivocado' })
      .expect(204);
    status = (await a.get('/api/payments').expect(200)).body as MonthStatus;
    expect(status.entries.find((e) => e.personId === lucia.personId)!.status).toBe('pending');
  });

  it('is admin and reception only', async () => {
    const c = await loginAs(app, 'coach@a.test');
    await c.get('/api/payments').expect(403);
  });

  it('keeps gym B out of gym A payments', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const status = (await a.get('/api/payments').expect(200)).body as MonthStatus;
    const b = await loginAs(app, 'admin@b.test');
    await b
      .post('/api/payments')
      .send({ personId: status.entries[0]!.personId, month: today.month, amountCents: 100 })
      .expect(404);
  });
});

describe('dashboard', () => {
  it('sums the month from the same data the payments screen shows', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const d = (await a.get('/api/dashboard').expect(200)).body as DashboardSummary;
    const status = (await a.get('/api/payments').expect(200)).body as MonthStatus;
    expect(d.today).toBe(today.date);
    expect(d.members.total).toBe(status.entries.length);
    expect(d.fees.paid).toBe(status.entries.filter((e) => e.status === 'paid').length);
    expect(d.fees.pending).toBe(status.entries.filter((e) => e.status === 'pending').length);
    expect(d.attendance.weeks).toHaveLength(4);
    expect(d.attendance.weeks.at(-1)!.start <= today.date).toBe(true);
  });

  it('is admin only, and gym B sees an empty gym', async () => {
    const c = await loginAs(app, 'coach@a.test');
    await c.get('/api/dashboard').expect(403);
    const b = await loginAs(app, 'admin@b.test');
    const d = (await b.get('/api/dashboard').expect(200)).body as DashboardSummary;
    expect(d.members.total).toBe(0);
    expect(d.fees.collectedCents).toBe(0);
  });
});
