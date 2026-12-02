import type { INestApplication } from '@nestjs/common';
import type { PendingTerms, TermsDoc } from '@bjj/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appPool, loginAs, ownerPool, resetData, seedGym, seedUser, startApp } from './helpers.js';

/** Conditions and waiver: drafts invisible, guardians accept per minor, acceptances immutable. */
const owner = ownerPool();
let app: INestApplication;
let gymA: string;
let kid1: string;
let kid2: string;

beforeAll(async () => {
  await resetData(owner);
  gymA = await seedGym(owner, 'gym-a');
  await seedUser(owner, 'admin@a.test', { gyms: [{ gymId: gymA, roles: ['admin'] }] });
  const tutor = await seedUser(owner, 'tutor@a.test', {
    gyms: [{ gymId: gymA, roles: ['member'] }],
  });
  const guardian = (
    await owner.query<{ id: string }>(
      `INSERT INTO person (gym_id, kind, first_name, last_name, user_id, updated_at)
       VALUES ($1, 'guardian', 'Marta', 'Tutora', $2, now()) RETURNING id`,
      [gymA, tutor],
    )
  ).rows[0]!.id;
  const kid = async (name: string) =>
    (
      await owner.query<{ id: string }>(
        `INSERT INTO person (gym_id, kind, first_name, last_name, belt, guardian_id, birth_date, updated_at)
         VALUES ($1, 'kid', $2, 'Peque', 'white', $3, '2016-01-01', now()) RETURNING id`,
        [gymA, name, guardian],
      )
    ).rows[0]!.id;
  kid1 = await kid('Leo');
  kid2 = await kid('Ada');
  app = await startApp();
});

afterAll(async () => {
  await app.close();
  await owner.end();
});

describe('terms', () => {
  it('asks nothing while the text is a draft pending legal review', async () => {
    const a = await loginAs(app, 'admin@a.test');
    await a
      .post('/api/terms')
      .send({ planId: null, title: 'Condiciones', body: 'Texto v1' })
      .expect(204);
    const t = await loginAs(app, 'tutor@a.test');
    expect((await t.get('/api/portal/terms').expect(200)).body).toEqual([]);
  });

  it('once approved, the guardian accepts once per minor; acceptances cannot be altered', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const doc = ((await a.get('/api/terms').expect(200)).body as TermsDoc[])[0]!;
    await a.post(`/api/terms/${doc.id}/approve`).send({}).expect(400);
    await a.post(`/api/terms/${doc.id}/approve`).send({ confirm: true }).expect(204);

    const t = await loginAs(app, 'tutor@a.test');
    let pending = (await t.get('/api/portal/terms').expect(200)).body as PendingTerms[];
    expect(pending.map((p) => p.personId).sort()).toEqual([kid1, kid2].sort());
    expect(pending.every((p) => p.forMinor)).toBe(true);

    await t
      .post('/api/portal/terms/accept')
      .send({ documentId: doc.id, personId: kid1, accepted: false })
      .expect(400);
    await t
      .post('/api/portal/terms/accept')
      .set('user-agent', 'test-browser')
      .send({ documentId: doc.id, personId: kid1, accepted: true })
      .expect(204);
    pending = (await t.get('/api/portal/terms').expect(200)).body as PendingTerms[];
    expect(pending.map((p) => p.personId)).toEqual([kid2]);

    const { rows } = await owner.query(
      `SELECT version, body_hash, user_agent, ip FROM terms_acceptance WHERE person_id = $1`,
      [kid1],
    );
    expect(rows[0]).toMatchObject({ version: 1, user_agent: 'test-browser' });
    expect(rows[0].body_hash).toMatch(/^[0-9a-f]{64}$/);

    // The API's role has no UPDATE or DELETE on acceptances.
    const appDb = appPool();
    await expect(appDb.query(`UPDATE terms_acceptance SET version = 9`)).rejects.toThrow(
      /permission/,
    );
    await expect(appDb.query(`DELETE FROM terms_acceptance`)).rejects.toThrow(/permission/);
    await appDb.end();
  });

  it('a new approved version must be accepted again', async () => {
    const a = await loginAs(app, 'admin@a.test');
    await a
      .post('/api/terms')
      .send({ planId: null, title: 'Condiciones', body: 'Texto v2' })
      .expect(204);
    const v2 = ((await a.get('/api/terms').expect(200)).body as TermsDoc[]).find(
      (d) => d.version === 2,
    )!;
    await a.post(`/api/terms/${v2.id}/approve`).send({ confirm: true }).expect(204);
    const t = await loginAs(app, 'tutor@a.test');
    const pending = (await t.get('/api/portal/terms').expect(200)).body as PendingTerms[];
    expect(pending.map((p) => p.version)).toEqual([2, 2]);
  });
});

describe('comments and suggestions', () => {
  it('stores an anonymous message with no author, no audit row and no time', async () => {
    const t = await loginAs(app, 'tutor@a.test');
    const before = (await owner.query('SELECT count(*)::int AS n FROM audit_log')).rows[0].n;
    await t
      .post('/api/portal/feedback')
      .send({ to: 'gym', body: 'Más clases de no-gi', anonymous: true })
      .expect(204);
    const after = (await owner.query('SELECT count(*)::int AS n FROM audit_log')).rows[0].n;
    expect(after).toBe(before);
    const { rows } = await owner.query(
      `SELECT author_person_id, pg_typeof(created_on)::text AS t, substr(id::text, 15, 1) AS v FROM feedback`,
    );
    expect(rows[0]).toEqual({ author_person_id: null, t: 'date', v: '4' });

    const a = await loginAs(app, 'admin@a.test');
    const inbox = (await a.get('/api/feedback').expect(200)).body as Array<{
      authorName: string | null;
      body: string;
    }>;
    expect(inbox).toEqual([
      expect.objectContaining({ body: 'Más clases de no-gi', authorName: null }),
    ]);
  });

  it('identified messages carry the name; only the addressed instructor sees theirs', async () => {
    const coach = await seedUser(owner, 'coach@a.test', {
      gyms: [{ gymId: gymA, roles: ['instructor'] }],
    });
    const t = await loginAs(app, 'tutor@a.test');
    const recipients = (await t.get('/api/portal/feedback/recipients').expect(200)).body as Array<{
      id: string;
    }>;
    expect(recipients.map((r) => r.id)).toEqual(['gym', coach]);
    await t
      .post('/api/portal/feedback')
      .send({ to: coach, body: 'Gracias por la clase', anonymous: false })
      .expect(204);
    const c = await loginAs(app, 'coach@a.test');
    const mine = (await c.get('/api/feedback').expect(200)).body as Array<{ authorName: string }>;
    expect(mine).toEqual([expect.objectContaining({ authorName: 'Marta Tutora', to: 'me' })]);
    const a = await loginAs(app, 'admin@a.test');
    const gymInbox = (await a.get('/api/feedback').expect(200)).body as unknown[];
    expect(gymInbox).toHaveLength(1);
  });
});
