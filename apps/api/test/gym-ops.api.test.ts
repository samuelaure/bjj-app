import type { INestApplication } from '@nestjs/common';
import type {
  ClassRoster,
  DashboardSummary,
  DeskStatus,
  Member,
  PaymentRow,
  Plan,
  PortalView,
  TodayClasses,
} from '@bjj/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gymDay } from '../src/common/gym-clock.js';
import { loginAs, ownerPool, resetData, seedGym, seedUser, startApp } from './helpers.js';

/** Members, attendance and payments through the real HTTP stack and the RLS-restricted role. */
const owner = ownerPool();
let app: INestApplication;
let gymA: string;
let gymB: string;
let planA: string;
let cashA: string;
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
      `INSERT INTO membership_plan (gym_id, name, fee_cents, updated_at)
       VALUES ($1, 'Adultos', 5500, now()) RETURNING id`,
      [gymA],
    )
  ).rows[0]!.id;
  cashA = (
    await owner.query<{ id: string }>(
      `INSERT INTO payment_method (gym_id, name, updated_at) VALUES ($1, 'Efectivo', now()) RETURNING id`,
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
    let desk = (await a.get('/api/payments').expect(200)).body as DeskStatus;
    expect(desk.today).toBe(today.date);
    const lucia = desk.entries.find((e) => e.firstName === 'Lucía')!;
    // No billing day set: due on the joining day, which is today.
    expect(lucia).toMatchObject({ status: 'pending', feeCents: 5500, nextDue: today.date });

    const paid = await a
      .post('/api/payments')
      .send({ personId: lucia.personId, methodId: cashA, amountCents: 5500 })
      .expect(201);
    expect(paid.body).toMatchObject({
      month: today.month,
      monthsCovered: 1,
      paidOn: today.date,
      methodName: 'Efectivo',
    });

    const members = (await a.get('/api/members').expect(200)).body as Member[];
    const m = members.find((x) => x.id === lucia.personId)!;
    expect(m.paymentStatus).toBe('paid');
    expect(m.nextDue! > today.date).toBe(true);

    const history = (await a.get(`/api/payments/person/${lucia.personId}`).expect(200))
      .body as PaymentRow[];
    expect(history).toHaveLength(1);

    await a
      .post(`/api/payments/${paid.body.id}/void`)
      .send({ reason: 'Cobrado al alumno equivocado' })
      .expect(204);
    desk = (await a.get('/api/payments').expect(200)).body as DeskStatus;
    expect(desk.entries.find((e) => e.personId === lucia.personId)!.status).toBe('pending');
    const after = (await a.get(`/api/payments/person/${lucia.personId}`).expect(200))
      .body as PaymentRow[];
    expect(after[0]).toMatchObject({ voided: true, voidReason: 'Cobrado al alumno equivocado' });
  });

  it('is overdue after the due date and refuses a member without a plan', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const desk = (await a.get('/api/payments').expect(200)).body as DeskStatus;
    const lucia = desk.entries.find((e) => e.firstName === 'Lucía')!;
    await owner.query(`UPDATE person SET joined_on = joined_on - 40 WHERE id = $1`, [
      lucia.personId,
    ]);
    const again = (await a.get('/api/payments').expect(200)).body as DeskStatus;
    expect(again.entries[0]).toMatchObject({ personId: lucia.personId, status: 'overdue' });
    await owner.query(`UPDATE person SET joined_on = joined_on + 40 WHERE id = $1`, [
      lucia.personId,
    ]);
    const mateo = desk.entries.find((e) => e.firstName === 'Mateo')!;
    await a
      .post('/api/payments')
      .send({ personId: mateo.personId, methodId: cashA, amountCents: 100 })
      .expect(400);
  });

  it('is admin and reception only', async () => {
    const c = await loginAs(app, 'coach@a.test');
    await c.get('/api/payments').expect(403);
  });

  it('keeps gym B out of gym A payments', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const desk = (await a.get('/api/payments').expect(200)).body as DeskStatus;
    const b = await loginAs(app, 'admin@b.test');
    await b
      .post('/api/payments')
      .send({ personId: desk.entries[0]!.personId, methodId: cashA, amountCents: 100 })
      .expect(404);
  });
});

describe('dashboard', () => {
  it('counts statuses from the same data the payments screen shows', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const d = (await a.get('/api/dashboard').expect(200)).body as DashboardSummary;
    const desk = (await a.get('/api/payments').expect(200)).body as DeskStatus;
    expect(d.today).toBe(today.date);
    expect(d.members.total).toBe(desk.entries.length);
    expect(d.fees.paid).toBe(desk.entries.filter((e) => e.status === 'paid').length);
    expect(d.fees.pending).toBe(desk.entries.filter((e) => e.status === 'pending').length);
    expect(d.fees.overdue).toBe(desk.entries.filter((e) => e.status === 'overdue').length);
    expect(d.attendance.weeks).toHaveLength(4);
    // Shortlist for grading: at most five, most classes first, all counted in the 30-day total.
    expect(d.topAttendance.length).toBeLessThanOrEqual(5);
    const counts = d.topAttendance.map((p) => p.classes);
    expect(counts).toEqual([...counts].sort((x, y) => y - x));
    expect(counts.reduce((s, n) => s + n, 0)).toBeLessThanOrEqual(d.attendance.last30Days);
  });

  it('is admin only, and gym B sees an empty gym', async () => {
    const c = await loginAs(app, 'coach@a.test');
    await c.get('/api/dashboard').expect(403);
    const b = await loginAs(app, 'admin@b.test');
    const d = (await b.get('/api/dashboard').expect(200)).body as DashboardSummary;
    expect(d.members.total).toBe(0);
    expect(d.fees.collectedCents).toBe(0);
    expect(d.topAttendance).toEqual([]);
  });
});

describe('plans, methods and archiving', () => {
  it('lets the admin create and edit plans and methods; others cannot', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const p = (
      await a
        .post('/api/plans')
        .send({ name: 'Trimestral', feeCents: 15000, periodMonths: 3 })
        .expect(201)
    ).body as Plan;
    expect(p).toMatchObject({ periodMonths: 3, active: true });
    await a
      .post('/api/plans')
      .send({ name: 'Trimestral', feeCents: 1, periodMonths: 1 })
      .expect(409);
    await a
      .put(`/api/plans/${p.id}`)
      .send({ name: 'Trimestral', feeCents: 14000, periodMonths: 3, active: false })
      .expect(200);
    const active = (await a.get('/api/plans').expect(200)).body as Plan[];
    expect(active.some((x) => x.id === p.id)).toBe(false);
    const all = (await a.get('/api/plans?all=1').expect(200)).body as Plan[];
    expect(all.find((x) => x.id === p.id)).toMatchObject({ feeCents: 14000, active: false });
    const c = await loginAs(app, 'coach@a.test');
    await c.post('/api/payment-methods').send({ name: 'Bizum' }).expect(403);
    await a.post('/api/payment-methods').send({ name: 'Bizum' }).expect(201);
  });

  it('archives and restores a member, keeping them out of the active list', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const list = (await a.get('/api/members').expect(200)).body as Member[];
    const id = list[0]!.id;
    const archived = (await a.post(`/api/members/${id}/archive`).expect(201)).body as Member;
    expect(archived.archived).toBe(true);
    const active = (await a.get('/api/members').expect(200)).body as Member[];
    expect(active.some((m) => m.id === id)).toBe(false);
    const gone = (await a.get('/api/members?archived=1').expect(200)).body as Member[];
    expect(gone.map((m) => m.id)).toEqual([id]);
    await a.post(`/api/members/${id}/restore`).expect(201);
  });
});

describe('portal and reported payments', () => {
  it('lets a member report a payment with a receipt and the desk approve it', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const desk = (await a.get('/api/payments').expect(200)).body as DeskStatus;
    const lucia = desk.entries.find((e) => e.firstName === 'Lucía')!;
    const link = await a
      .post(`/api/members/${lucia.personId}/portal-access`)
      .send({ email: 'lucia.portal@a.test' })
      .expect(201);
    expect(link.body.url).toContain('/set-password');
    // Give the new account the suite's password directly (the setup-link flow is tested in auth).
    await owner.query(
      `UPDATE user_account SET password_hash =
         (SELECT password_hash FROM user_account WHERE email = 'admin@a.test')
       WHERE email = 'lucia.portal@a.test'`,
    );

    const m = await loginAs(app, 'lucia.portal@a.test');
    const view = (await m.get('/api/portal').expect(200)).body as PortalView;
    expect(view.people.map((p) => p.personId)).toEqual([lucia.personId]);
    await m.get('/api/members').expect(403);

    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    // HTML renamed .png is refused by content, not by name.
    await m
      .post('/api/portal/reports')
      .field('personId', lucia.personId)
      .field('methodId', cashA)
      .field('amountCents', '5500')
      .attach('file', Buffer.from('<html></html>'), 'recibo.png')
      .expect(400);
    // Someone else's person: 404.
    const mateo = desk.entries.find((e) => e.firstName === 'Mateo')!;
    await m
      .post('/api/portal/reports')
      .field('personId', mateo.personId)
      .field('methodId', cashA)
      .field('amountCents', '5500')
      .attach('file', png, 'recibo.png')
      .expect(404);
    const report = await m
      .post('/api/portal/reports')
      .field('personId', lucia.personId)
      .field('methodId', cashA)
      .field('amountCents', '5500')
      .attach('file', png, 'recibo.png')
      .expect(201);
    expect(report.body).toMatchObject({ status: 'pending', fileType: 'image/png' });

    const pending = (await a.get('/api/payment-reports').expect(200)).body as Array<{
      id: string;
    }>;
    expect(pending.map((r) => r.id)).toContain(report.body.id);
    const file = await a.get(`/api/payment-reports/${report.body.id}/file`).expect(200);
    expect(file.headers['content-type']).toBe('image/png');
    await a.post(`/api/payment-reports/${report.body.id}/approve`).expect(201);
    await a.post(`/api/payment-reports/${report.body.id}/approve`).expect(409);
    const after = (await m.get('/api/portal').expect(200)).body as PortalView;
    expect(after.people[0]!.status).toBe('paid');
    expect(after.people[0]!.reports[0]!.status).toBe('approved');
  });
});

describe('delete test data', () => {
  it('removes only demo people (with history) and demo logins, keeping a copy', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const demo = (
      await a
        .post('/api/members')
        .send({ ...adult, firstName: 'Demo' })
        .expect(201)
    ).body as Member;
    await owner.query(`UPDATE person SET is_demo = true WHERE id = $1`, [demo.id]);
    const before = ((await a.get('/api/members').expect(200)).body as Member[]).length;
    const c = await loginAs(app, 'coach@a.test');
    await c.post('/api/demo-data/purge').expect(403);
    const res = await a.post('/api/demo-data/purge').expect(201);
    expect(res.body).toMatchObject({ people: 1 });
    const left = (await a.get('/api/members').expect(200)).body as Member[];
    expect(left).toHaveLength(before - 1);
    const { rows } = await owner.query('SELECT count(*)::int AS n FROM demo_purge_archive');
    expect(rows[0].n).toBe(1);
    // Gym B's purge touches nothing in gym A.
    const b = await loginAs(app, 'admin@b.test');
    expect((await b.post('/api/demo-data/purge').expect(201)).body).toMatchObject({ people: 0 });
  });
});
