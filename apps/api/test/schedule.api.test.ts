import type { INestApplication } from '@nestjs/common';
import type { CheckinCodeResponse, ClassRoster, ScheduleWeek } from '@bjj/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gymDay, gymMinuteOfDay } from '../src/common/gym-clock.js';
import { loginAs, ownerPool, resetData, seedGym, seedUser, startApp } from './helpers.js';

/** Weekly timetable, "I'm coming" notices and QR check-in, through HTTP and RLS. */
const owner = ownerPool();
let app: INestApplication;
let gymA: string;
let gymB: string;
let runningNow: string;
let lucia: string;
const today = gymDay('Europe/Madrid');

beforeAll(async () => {
  await resetData(owner);
  gymA = await seedGym(owner, 'gym-a');
  gymB = await seedGym(owner, 'gym-b');
  await seedUser(owner, 'desk@a.test', { gyms: [{ gymId: gymA, roles: ['reception'] }] });
  await seedUser(owner, 'coach@a.test', { gyms: [{ gymId: gymA, roles: ['instructor'] }] });
  const memberId = await seedUser(owner, 'lucia@a.test', {
    gyms: [{ gymId: gymA, roles: ['member'] }],
  });
  await seedUser(owner, 'member@b.test', { gyms: [{ gymId: gymB, roles: ['member'] }] });
  lucia = (
    await owner.query<{ id: string }>(
      `INSERT INTO person (gym_id, kind, first_name, last_name, belt, user_id, updated_at)
       VALUES ($1, 'adult', 'Lucía', 'Ferrer', 'blue', $2, now()) RETURNING id`,
      [gymA, memberId],
    )
  ).rows[0]!.id;
  // A class running right now (gym time), so check-in has something to land on.
  const minute = gymMinuteOfDay('Europe/Madrid');
  runningNow = (
    await owner.query<{ id: string }>(
      `INSERT INTO class_schedule (gym_id, name, audience, weekday, start_minute, end_minute, updated_at)
       VALUES ($1, 'Adultos', 'adults', $2, $3, $4, now()) RETURNING id`,
      [gymA, today.weekday, Math.max(0, minute - 10), Math.min(1439, minute + 60)],
    )
  ).rows[0]!.id;
  app = await startApp();
});

afterAll(async () => {
  await app.close();
  await owner.end();
});

describe('weekly timetable and notices', () => {
  it('shows 7 days from today and lets a member say they are coming', async () => {
    const m = await loginAs(app, 'lucia@a.test');
    const week = (await m.get('/api/schedule').expect(200)).body as ScheduleWeek;
    expect(week.days).toHaveLength(7);
    expect(week.days[0]!.date).toBe(today.date);
    expect(week.days[0]!.classes.map((c) => c.scheduleId)).toContain(runningNow);
    expect(week.people.map((p) => p.personId)).toEqual([lucia]);

    await m
      .put('/api/schedule/intent')
      .send({ scheduleId: runningNow, date: today.date, personId: lucia, going: true })
      .expect(204);
    const after = (await m.get('/api/schedule').expect(200)).body as ScheduleWeek;
    expect(after.intents).toEqual([{ scheduleId: runningNow, date: today.date, personId: lucia }]);

    // A notice is not attendance.
    const c = await loginAs(app, 'coach@a.test');
    const roster = (await c.get(`/api/classes/${runningNow}/roster?date=${today.date}`).expect(200))
      .body as ClassRoster;
    expect(roster.entries[0]).toMatchObject({ personId: lucia, intends: true, present: false });
  });

  it('keeps other gyms out', async () => {
    const b = await loginAs(app, 'member@b.test');
    await b
      .put('/api/schedule/intent')
      .send({ scheduleId: runningNow, date: today.date, personId: lucia, going: true })
      .expect(404);
  });
});

describe('QR check-in', () => {
  it('marks the member present in the running class, visible to the instructor as QR', async () => {
    const d = await loginAs(app, 'desk@a.test');
    const code = (await d.get('/api/checkin/code').expect(200)).body as CheckinCodeResponse;
    // Same code within the minute: the screen and a phone that loaded it agree.
    expect(((await d.get('/api/checkin/code').expect(200)).body as CheckinCodeResponse).code).toBe(
      code.code,
    );

    const m = await loginAs(app, 'lucia@a.test');
    await m.post('/api/checkin').send({ code: 'not-a-real-code' }).expect(400);
    const res = await m.post('/api/checkin').send({ code: code.code }).expect(200);
    expect(res.body).toMatchObject({ className: 'Adultos', firstName: 'Lucía' });

    const c = await loginAs(app, 'coach@a.test');
    const roster = (await c.get(`/api/classes/${runningNow}/roster?date=${today.date}`).expect(200))
      .body as ClassRoster;
    expect(roster.entries[0]).toMatchObject({ present: true, source: 'qr' });

    // A gym B member cannot use gym A's code.
    const b = await loginAs(app, 'member@b.test');
    await b.post('/api/checkin').send({ code: code.code }).expect(400);
  });

  it('refuses an expired code', async () => {
    const d = await loginAs(app, 'desk@a.test');
    const code = (await d.get('/api/checkin/code').expect(200)).body as CheckinCodeResponse;
    await owner.query(
      `UPDATE checkin_code SET expires_at = now() - interval '1 second' WHERE code = $1`,
      [code.code],
    );
    const m = await loginAs(app, 'lucia@a.test');
    await m.post('/api/checkin').send({ code: code.code }).expect(400);
  });

  it('is members only to scan and desk only to show', async () => {
    const c = await loginAs(app, 'coach@a.test');
    await c.get('/api/checkin/code').expect(403);
    const m = await loginAs(app, 'lucia@a.test');
    await m.get('/api/checkin/code').expect(403);
  });
});
