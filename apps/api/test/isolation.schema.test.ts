import { afterAll, describe, expect, it } from 'vitest';
import { ownerPool } from './helpers.js';

/**
 * Guards against the realistic way tenant isolation breaks: not a bug in an existing policy, but
 * a new table in some later release that has a gym_id column and nobody enabled RLS on it.
 * Any table with gym_id must have RLS enabled AND forced AND at least one policy — or be listed
 * here with the reason it is safe.
 */
const EXEMPT: Record<string, string> = {
  auth_session:
    'holds only a token hash and ids; looked up by token hash before any context exists',
};

const owner = ownerPool();
afterAll(() => owner.end());

describe('schema: every gym-scoped table is protected by RLS', () => {
  it('has RLS enabled, forced and with a policy on every table with a gym_id column', async () => {
    const { rows } = await owner.query<{
      table: string;
      enabled: boolean;
      forced: boolean;
      policies: number;
    }>(`
      SELECT c.relname AS table, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
             (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
      WHERE c.relkind = 'r'
        AND EXISTS (SELECT 1 FROM pg_attribute a
                    WHERE a.attrelid = c.oid AND a.attname = 'gym_id' AND NOT a.attisdropped)
      ORDER BY 1`);

    expect(rows.length).toBeGreaterThan(0);
    const unprotected = rows
      .filter((r) => !EXEMPT[r.table])
      .filter((r) => !r.enabled || !r.forced || r.policies === 0)
      .map((r) => r.table);
    expect(unprotected).toEqual([]);
  });

  it('gives the API role no way around RLS', async () => {
    const { rows } = await owner.query<{ rolsuper: boolean; rolbypassrls: boolean; owns: number }>(`
      SELECT r.rolsuper, r.rolbypassrls,
             (SELECT count(*)::int FROM pg_class c WHERE c.relowner = r.oid) AS owns
      FROM pg_roles r WHERE r.rolname = 'bjj_app'`);
    // Owning a table exempts its owner from non-forced RLS; bjj_app must own nothing.
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false, owns: 0 });
  });

  it('keeps audit_log append-only for the API role', async () => {
    const { rows } = await owner.query<{ privilege_type: string }>(`
      SELECT privilege_type FROM information_schema.role_table_grants
      WHERE grantee = 'bjj_app' AND table_name = 'audit_log' ORDER BY 1`);
    expect(rows.map((r) => r.privilege_type)).toEqual(['INSERT', 'SELECT']);
  });
});
