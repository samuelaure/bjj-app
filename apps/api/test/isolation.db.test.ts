import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appPool, ownerPool, resetData, seedGym, seedUser } from './helpers.js';

/**
 * Isolation at the database layer, with no API in between: if the API ever forgets a filter,
 * these are the guarantees that still hold.
 */
const owner = ownerPool();
const app = appPool();
let gymA: string;
let gymB: string;
let adminA: string;
let adminB: string;

beforeAll(async () => {
  await resetData(owner);
  gymA = await seedGym(owner, 'gym-a');
  gymB = await seedGym(owner, 'gym-b');
  adminA = await seedUser(owner, 'admin@a.test', { gyms: [{ gymId: gymA, roles: ['admin'] }] });
  adminB = await seedUser(owner, 'admin@b.test', { gyms: [{ gymId: gymB, roles: ['admin'] }] });
  for (const [gymId, actor] of [
    [gymA, adminA],
    [gymB, adminB],
  ] as const) {
    await owner.query(
      `INSERT INTO audit_log (gym_id, actor_user_id, entity, entity_id, action) VALUES ($1, $2, 'test', 'x', 'seed')`,
      [gymId, actor],
    );
  }
});

afterAll(async () => {
  await owner.end();
  await app.end();
});

/** Runs queries as bjj_app inside a transaction with the given context, then rolls back. */
async function asApp<T>(
  ctx: { gymId?: string; userId?: string },
  fn: (c: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await app.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('app.gym_id', $1, true), set_config('app.user_id', $2, true)`,
      [ctx.gymId ?? '', ctx.userId ?? ''],
    );
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

const gymIdsIn = async (c: pg.PoolClient, table: string) =>
  (await c.query<{ gym_id: string }>(`SELECT DISTINCT gym_id FROM ${table}`)).rows.map(
    (r) => r.gym_id,
  );

describe('RLS: reading', () => {
  it.each(['gym_role', 'audit_log'])('%s shows only the current gym', async (table) => {
    expect(await asApp({ gymId: gymA }, (c) => gymIdsIn(c, table))).toEqual([gymA]);
    expect(await asApp({ gymId: gymB }, (c) => gymIdsIn(c, table))).toEqual([gymB]);
  });

  it.each(['gym_role', 'audit_log', 'user_account'])(
    '%s returns nothing without a context (fails closed)',
    async (table) => {
      const { rows } = await asApp({}, (c) => c.query(`SELECT 1 FROM ${table}`));
      expect(rows).toHaveLength(0);
    },
  );

  it('user_account shows only members of the current gym', async () => {
    const { rows } = await asApp({ gymId: gymA }, (c) =>
      c.query<{ id: string }>('SELECT id FROM user_account'),
    );
    expect(rows.map((r) => r.id)).toEqual([adminA]);
  });

  it('a user with no gym context sees only their own account', async () => {
    const { rows } = await asApp({ userId: adminB }, (c) =>
      c.query<{ id: string }>('SELECT id FROM user_account'),
    );
    expect(rows.map((r) => r.id)).toEqual([adminB]);
  });
});

describe('RLS: writing', () => {
  it('cannot insert a row for another gym', async () => {
    await expect(
      asApp({ gymId: gymA }, (c) =>
        c.query(`INSERT INTO gym_role (gym_id, user_id, role) VALUES ($1, $2, 'reception')`, [
          gymB,
          adminA,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('cannot update or delete another gym’s rows (they are invisible)', async () => {
    const result = await asApp({ gymId: gymA }, async (c) => ({
      updated: (await c.query(`UPDATE gym SET name = 'hacked' WHERE id = $1`, [gymB])).rowCount,
      deleted: (await c.query(`DELETE FROM gym_role WHERE gym_id = $1`, [gymB])).rowCount,
    }));
    expect(result).toEqual({ updated: 0, deleted: 0 });
  });

  it('cannot alter or erase the audit log, even in its own gym', async () => {
    await expect(asApp({ gymId: gymA }, (c) => c.query(`DELETE FROM audit_log`))).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      asApp({ gymId: gymA }, (c) => c.query(`UPDATE audit_log SET action = 'x'`)),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('SECURITY DEFINER helpers', () => {
  it('app_can_issue_password_link refuses accounts shared with another gym', async () => {
    const shared = await seedUser(owner, 'shared@ab.test', {
      gyms: [
        { gymId: gymA, roles: ['instructor'] },
        { gymId: gymB, roles: ['instructor'] },
      ],
    });
    const allowed = (gymId: string, userId: string) =>
      asApp(
        { gymId },
        async (c) =>
          (await c.query<{ ok: boolean }>('SELECT app_can_issue_password_link($1) AS ok', [userId]))
            .rows[0]!.ok,
      );
    expect(await allowed(gymA, adminA)).toBe(true);
    expect(await allowed(gymA, adminB)).toBe(false); // not in this gym
    expect(await allowed(gymA, shared)).toBe(false); // also in gym B
  });
});
