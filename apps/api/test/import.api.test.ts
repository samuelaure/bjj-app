import type { INestApplication } from '@nestjs/common';
import type { ImportPreview, ImportResult, Member, PaymentRow } from '@bjj/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMonths } from '../src/common/billing.js';
import { gymDay } from '../src/common/gym-clock.js';
import { loginAs, ownerPool, resetData, seedGym, seedUser, startApp } from './helpers.js';

/** CSV import of the notebook (docs/plan-2026-12-09.md), through HTTP, roles and RLS. */
const owner = ownerPool();
let app: INestApplication;
let gymA: string;
let gymB: string;
const today = gymDay('Europe/Madrid');
const lastMonth = addMonths(today.month, -1);

const HEADER =
  'nombre;apellidos;tipo;cinturon;grados;fecha_nacimiento;telefono;email;plan;dia_cobro;fecha_alta;pagado_hasta;tutor_nombre;tutor_apellidos;tutor_telefono;tutor_email';
const csv = (...rows: string[]) => `\uFEFF${HEADER}\r\n${rows.join('\r\n')}\r\n`;
const NOTEBOOK = csv(
  `Ana;Pérez;adulto;azul;2;1990-05-01;600000001;ana@a.test;Mensual;5;01/03/2024;${lastMonth};;;;`,
  'Pol;Mora;niño;amarillo;1;2016-02-01;;;Niños;;2025-09-01;;Clara;Mora;600111222;clara@a.test',
  'Mar;Mora;niño;;;2018-07-07;;;Niños;;2025-09-01;;Clara;Mora;600111222;clara@a.test',
  'Iker;Sanz;;;;;;;;;;;;;;',
);

beforeAll(async () => {
  await resetData(owner);
  gymA = await seedGym(owner, 'gym-a');
  gymB = await seedGym(owner, 'gym-b');
  await seedUser(owner, 'admin@a.test', { gyms: [{ gymId: gymA, roles: ['admin'] }] });
  await seedUser(owner, 'desk@a.test', { gyms: [{ gymId: gymA, roles: ['reception'] }] });
  await seedUser(owner, 'admin@b.test', { gyms: [{ gymId: gymB, roles: ['admin'] }] });
  for (const [name, fee] of [
    ['Mensual', 5000],
    ['Niños', 4000],
  ] as const) {
    await owner.query(
      `INSERT INTO membership_plan (gym_id, name, fee_cents, updated_at) VALUES ($1, $2, $3, now())`,
      [gymA, name, fee],
    );
  }
  app = await startApp();
});

afterAll(async () => {
  await app.close();
  await owner.end();
});

const body = (text: string, fileHash?: string) => ({
  fileName: 'cuaderno.csv',
  csv: text,
  fileHash,
});

describe('member import', () => {
  it('is admin only', async () => {
    const desk = await loginAs(app, 'desk@a.test');
    await desk.post('/api/members/import/preview').send(body(NOTEBOOK)).expect(403);
    await desk.post('/api/members/import').send(body(NOTEBOOK)).expect(403);
  });

  it('previews without writing anything', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const p = (await a.post('/api/members/import/preview').send(body(NOTEBOOK)).expect(200))
      .body as ImportPreview;
    expect(p.fileError).toBeNull();
    expect(p.counts).toEqual({ new: 4, existing: 0, error: 0 });
    expect(p.importedBefore).toBeNull();
    expect(p.rows.map((r) => [r.line, r.name, r.kind, r.planName])).toEqual([
      [2, 'Ana Pérez', 'adult', 'Mensual'],
      [3, 'Pol Mora', 'kid', 'Niños'],
      [4, 'Mar Mora', 'kid', 'Niños'],
      [5, 'Iker Sanz', 'adult', null],
    ]);
    // The kids have a plan, joined months ago and no "paid up to": warned they would owe.
    expect(p.rows[1]!.warnings).toEqual([{ field: 'pagado_hasta', code: 'owes_since_joining' }]);
    const { rows } = await owner.query('SELECT 1 FROM person WHERE gym_id = $1', [gymA]);
    expect(rows).toHaveLength(0);
  });

  it('reports row errors and refuses to import a file that has any', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const bad = csv(
      'Eva;Gil;;;;;;;Oro;;;;;;;',
      'Eva;Gil;;;;;;;;;;;;;;',
      'Leo;Ruiz;niño;negro;;;;;;;;;;;;',
    );
    const p = (await a.post('/api/members/import/preview').send(body(bad)).expect(200))
      .body as ImportPreview;
    expect(p.counts).toEqual({ new: 0, existing: 0, error: 3 });
    expect(p.rows.map((r) => r.errors.map((e) => e.code))).toEqual([
      ['unknown_plan'],
      ['duplicate_in_file'],
      ['belt_not_for_kind', 'guardian_required', 'guardian_required'],
    ]);
    await a.post('/api/members/import').send(body(bad)).expect(400);
    const missing = (
      await a.post('/api/members/import/preview').send(body('nombre;telefono\nAna;1')).expect(200)
    ).body as ImportPreview;
    expect(missing).toMatchObject({ fileError: 'missing_columns', missingColumns: ['apellidos'] });
  });

  it('refuses a confirm whose file is not the one previewed', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const p = (await a.post('/api/members/import/preview').send(body(NOTEBOOK)).expect(200))
      .body as ImportPreview;
    const changed = `${NOTEBOOK}Otro;Más;;;;;;;;;;;;;;\r\n`;
    const res = await a.post('/api/members/import').send(body(changed, p.fileHash)).expect(409);
    expect(res.body.error.code).toBe('import.file_changed');
  });

  it('imports members, one shared guardian, the opening month and the audit trail', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const p = (await a.post('/api/members/import/preview').send(body(NOTEBOOK)).expect(200))
      .body as ImportPreview;
    const r = (await a.post('/api/members/import').send(body(NOTEBOOK, p.fileHash)).expect(201))
      .body as ImportResult;
    expect(r).toMatchObject({ created: 4, skipped: 0, guardiansCreated: 1 });

    const members = (await a.get('/api/members').expect(200)).body as Member[];
    expect(members).toHaveLength(4);
    const ana = members.find((m) => m.firstName === 'Ana')!;
    expect(ana).toMatchObject({
      kind: 'adult',
      belt: 'blue',
      stripes: 2,
      email: 'ana@a.test',
      planName: 'Mensual',
      billingDay: 5,
      joinedOn: '2024-03-01',
      birthDate: '1990-05-01',
    });
    // Paid up to last month per the notebook: owes from this month, not since 2024.
    expect(ana.nextDue).toBe(`${today.month}-05`);
    const history = (await a.get(`/api/payments/person/${ana.id}`).expect(200))
      .body as PaymentRow[];
    expect(history).toEqual([
      expect.objectContaining({ kind: 'opening', month: lastMonth, amountCents: 0 }),
    ]);

    const kids = members.filter((m) => m.kind === 'kid');
    expect(kids.map((k) => k.guardian?.id)).toEqual([kids[0]!.guardian!.id, kids[0]!.guardian!.id]);
    expect(kids[0]!.guardian).toMatchObject({ firstName: 'Clara', email: 'clara@a.test' });
    expect(members.find((m) => m.firstName === 'Iker')).toMatchObject({
      planName: null,
      billingDay: null,
      belt: 'white',
    });

    const audit = await owner.query<{ entity: string; action: string; n: number }>(
      `SELECT entity, action, count(*)::int AS n FROM audit_log WHERE gym_id = $1
       GROUP BY 1, 2 ORDER BY 1`,
      [gymA],
    );
    expect(audit.rows).toEqual([
      { entity: 'member_import', action: 'import', n: 1 },
      { entity: 'person', action: 'import', n: 5 },
    ]);
    const events = (await a.get(`/api/members/${ana.id}/history`).expect(200)).body as Array<{
      action: string;
    }>;
    expect(events.map((e) => e.action)).toEqual(['import']);
  });

  it('is idempotent: the same file again creates nothing and says it was imported', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const p = (await a.post('/api/members/import/preview').send(body(NOTEBOOK)).expect(200))
      .body as ImportPreview;
    expect(p.importedBefore).not.toBeNull();
    expect(p.counts).toEqual({ new: 0, existing: 4, error: 0 });
    expect(p.rows.every((r) => r.existingId !== null)).toBe(true);
    const r = (await a.post('/api/members/import').send(body(NOTEBOOK)).expect(201))
      .body as ImportResult;
    expect(r).toMatchObject({ created: 0, skipped: 4, guardiansCreated: 0 });
    const { rows } = await owner.query('SELECT 1 FROM person WHERE gym_id = $1', [gymA]);
    expect(rows).toHaveLength(5);
  });

  it('matches existing members without accents or case, but not namesakes born apart', async () => {
    const a = await loginAs(app, 'admin@a.test');
    const p = (
      await a
        .post('/api/members/import/preview')
        .send(
          body(
            csv(
              'ANA;perez;;;;1990-05-01;;;;;;;;;;',
              'Ana;Pérez;;;;1999-01-01;;;;;;;;;;',
              'Nico;Mora;niño;;;;;;;;;;clara;MORA;;',
            ),
          ),
        )
        .expect(200)
    ).body as ImportPreview;
    expect(p.rows.map((r) => r.status)).toEqual(['existing', 'new', 'new']);
    await a
      .post('/api/members/import')
      .send(body(csv('Nico;Mora;niño;;;;;;;;;;clara;MORA;;')))
      .expect(201);
    // The existing guardian (same name) is reused, not duplicated.
    const { rows } = await owner.query(
      `SELECT count(*)::int AS n FROM person WHERE gym_id = $1 AND kind = 'guardian'`,
      [gymA],
    );
    expect(rows[0].n).toBe(1);
  });

  it("never sees or matches another gym's members", async () => {
    const b = await loginAs(app, 'admin@b.test');
    const p = (await b.post('/api/members/import/preview').send(body(NOTEBOOK)).expect(200))
      .body as ImportPreview;
    // Gym B has no plans: the rows with one are errors; none match gym A's people.
    expect(p.importedBefore).toBeNull();
    expect(p.rows.map((r) => r.status)).toEqual(['error', 'error', 'error', 'new']);
    expect(p.rows.every((r) => r.existingId === null)).toBe(true);
  });
});

describe('migration: opening adjustments', () => {
  it('accepts kind opening and still rejects unknown kinds', async () => {
    const { rows } = await owner.query<{ id: string; created_by: string }>(
      `SELECT p.id, u.id AS created_by FROM person p, user_account u
       WHERE p.gym_id = $1 AND p.kind = 'adult' AND u.email = 'admin@a.test' LIMIT 1`,
      [gymA],
    );
    const insert = (kind: string) =>
      owner.query(
        `INSERT INTO membership_adjustment (gym_id, person_id, kind, period, months, reason, created_by)
         VALUES ($1, $2, $3, date_trunc('month', now())::date, 1, 'test', $4)`,
        [gymA, rows[0]!.id, kind, rows[0]!.created_by],
      );
    await expect(insert('opening')).resolves.toBeDefined();
    await expect(insert('gift')).rejects.toThrow(/membership_adjustment_kind_known/);
  });
});
