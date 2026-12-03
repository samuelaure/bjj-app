import type { INestApplication } from '@nestjs/common';
import type { Member, PublicGym, SignupRow, TermsDoc } from '@bjj/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginAs, ownerPool, resetData, seedGym, seedUser, startApp } from './helpers.js';

/** Public self-registration → request → desk approves (members created) or discards (data cleared). */
const owner = ownerPool();
let app: INestApplication;
let gymA: string;
let plan: string;

beforeAll(async () => {
  await resetData(owner);
  gymA = await seedGym(owner, 'gym-a');
  await seedGym(owner, 'gym-b');
  await seedUser(owner, 'admin@a.test', { gyms: [{ gymId: gymA, roles: ['admin'] }] });
  plan = (
    await owner.query<{ id: string }>(
      `INSERT INTO membership_plan (gym_id, name, fee_cents, updated_at) VALUES ($1, 'Niños', 4000, now()) RETURNING id`,
      [gymA],
    )
  ).rows[0]!.id;
  app = await startApp();
});

afterAll(async () => {
  await app.close();
  await owner.end();
});

const http = () => request(app.getHttpServer());
const guardianSignup = {
  as: 'guardian',
  firstName: 'Clara',
  lastName: 'Mora',
  email: 'clara@a.test',
  phone: '600111222',
  kids: [
    { firstName: 'Pol', lastName: 'Mora', birthDate: '2017-03-01' },
    { firstName: 'Mar', lastName: 'Mora', birthDate: '' },
  ],
  wantsTrial: true,
};

describe('self-registration', () => {
  it('shows the gym page, stores a request, and approval creates guardian and kids', async () => {
    const g = (await http().get('/api/public/gyms/gym-a').expect(200)).body as PublicGym;
    expect(g.plans.map((p) => p.id)).toEqual([plan]);
    expect(g.terms).toBeNull();
    await http().get('/api/public/gyms/nope').expect(404);

    await http()
      .post('/api/public/gyms/gym-a/signup')
      .send({ ...guardianSignup, planId: plan })
      .expect(204);
    const a = await loginAs(app, 'admin@a.test');
    const list = (await a.get('/api/signups').expect(200)).body as SignupRow[];
    expect(list).toEqual([
      expect.objectContaining({
        as: 'guardian',
        kids: ['Pol Mora', 'Mar Mora'],
        wantsTrial: true,
        planName: 'Niños',
      }),
    ]);
    const res = await a.post(`/api/signups/${list[0]!.id}/approve`).expect(201);
    expect(res.body.members).toHaveLength(2);
    const kid = (await a.get(`/api/members/${res.body.members[0]}`).expect(200)).body as Member;
    expect(kid).toMatchObject({ kind: 'kid', planName: 'Niños', belt: 'white' });
    expect(kid.guardian).toMatchObject({ firstName: 'Clara', email: 'clara@a.test' });
    await a.post(`/api/signups/${list[0]!.id}/approve`).expect(409);
  });

  it('drops honeypot submissions silently and clears personal data on discard', async () => {
    await http()
      .post('/api/public/gyms/gym-a/signup')
      .send({ ...guardianSignup, website: 'http://spam' })
      .expect(204);
    await http()
      .post('/api/public/gyms/gym-a/signup')
      .send({ as: 'adult', firstName: 'Bot', lastName: 'No', email: 'x@a.test', phone: '1' })
      .expect(204);
    const a = await loginAs(app, 'admin@a.test');
    const list = (await a.get('/api/signups').expect(200)).body as SignupRow[];
    expect(list.map((r) => r.name)).toEqual(['Bot No']);
    await a.post(`/api/signups/${list[0]!.id}/discard`).send({ note: 'Prueba' }).expect(204);
    const { rows } = await owner.query(`SELECT payload, ip FROM signup_request WHERE id = $1`, [
      list[0]!.id,
    ]);
    expect(rows[0]).toEqual({ payload: {}, ip: null });
  });

  it('requires accepting the approved conditions when there are any', async () => {
    const a = await loginAs(app, 'admin@a.test');
    await a.post('/api/terms').send({ planId: null, title: 'C', body: 'Texto' }).expect(204);
    const doc = ((await a.get('/api/terms').expect(200)).body as TermsDoc[])[0]!;
    await a.post(`/api/terms/${doc.id}/approve`).send({ confirm: true }).expect(204);
    const g = (await http().get('/api/public/gyms/gym-a').expect(200)).body as PublicGym;
    expect(g.terms?.id).toBe(doc.id);
    const adult = {
      as: 'adult',
      firstName: 'Eva',
      lastName: 'Gil',
      email: 'eva@a.test',
      phone: '6',
    };
    await http().post('/api/public/gyms/gym-a/signup').send(adult).expect(400);
    await http()
      .post('/api/public/gyms/gym-a/signup')
      .send({ ...adult, termsDocumentId: doc.id, acceptedTerms: true })
      .expect(204);
  });
});
