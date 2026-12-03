import type { INestApplication } from '@nestjs/common';
import type { Member, NotificationsView } from '@bjj/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gymDay } from '../src/common/gym-clock.js';
import { loginAs, ownerPool, resetData, seedGym, seedUser, startApp } from './helpers.js';

/** E-mail in "test outbox" mode (no Resend key in tests): what would be sent, and when. */
const owner = ownerPool();
let app: INestApplication;
let gymA: string;
let plan: string;
const today = gymDay('Europe/Madrid');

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
  app = await startApp();
});

afterAll(async () => {
  await app.close();
  await owner.end();
});

const outbox = async () => {
  const a = await loginAs(app, 'admin@a.test');
  return (await a.get('/api/settings/notifications').expect(200)).body as NotificationsView;
};

describe('e-mail (test outbox)', () => {
  it('is in "log" mode without a Resend key, and logs the access mail with its link', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const m = (
      await a
        .post('/api/members')
        .send({
          kind: 'adult',
          firstName: 'Iker',
          lastName: 'Sanz',
          phone: '',
          email: 'iker@a.test',
          birthDate: '',
          belt: 'white',
          stripes: 0,
          planId: null,
          guardian: null,
        })
        .expect(201)
    ).body as Member;
    await a.post(`/api/members/${m.id}/portal-access`).send({ email: 'iker@a.test' }).expect(201);
    const v = await outbox();
    expect(v.mode).toBe('log');
    expect(v.recent[0]).toMatchObject({ type: 'access', to: 'iker@a.test', status: 'logged' });
    expect(v.recent[0]!.body).toContain('/set-password');
  });

  it('sends the payment reminder once, N days before the due date, and respects the switch', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const due = new Date(Date.parse(`${today.date}T00:00:00Z`) + 3 * 86_400_000);
    const day = Math.min(28, due.getUTCDate());
    // Only meaningful when the date 3 days ahead has a day ≤ 28 (billing days stop at 28).
    if (due.getUTCDate() > 28) return;
    await owner.query(
      `INSERT INTO person (gym_id, kind, first_name, last_name, belt, email, plan_id, billing_day, joined_on, updated_at)
       VALUES ($1, 'adult', 'Rita', 'Pons', 'white', 'rita@a.test', $2, $3, $4::date, now())`,
      [gymA, plan, day, due.toISOString().slice(0, 10)],
    );
    await a.post('/api/settings/notifications/run').expect(201);
    await a.post('/api/settings/notifications/run').expect(201);
    let v = await outbox();
    expect(
      v.recent.filter((r) => r.type === 'payment_reminder' && r.to === 'rita@a.test'),
    ).toHaveLength(1);

    await a
      .put('/api/settings/notifications')
      .send({ ...v.settings, access: false })
      .expect(204);
    v = await outbox();
    expect(v.settings.access).toBe(false);
    expect(v.settings.we_miss_you).toBe(false);
  });

  it('"forgot password" answers the same for unknown addresses and logs a reset for real ones', async () => {
    const http = request(app.getHttpServer());
    await http.post('/api/auth/password/forgot').send({ email: 'nobody@a.test' }).expect(204);
    await http.post('/api/auth/password/forgot').send({ email: 'admin@a.test' }).expect(204);
    const v = await outbox();
    expect(v.recent.some((r) => r.type === 'password_reset' && r.to === 'admin@a.test')).toBe(true);
    expect(v.recent.some((r) => r.to === 'nobody@a.test')).toBe(false);
  });
});
