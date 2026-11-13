# 0003 — Gym isolation with Postgres row-level security

**Date:** 2026-11-27 · **Status:** accepted

Every gym-scoped table has `gym_id`, and isolation is enforced in three layers:

1. **API.** The gym comes only from the session, never from a URL or body. `DbContextInterceptor`
   runs each authenticated request in one transaction that sets `app.gym_id` / `app.user_id` with
   `set_config(..., true)` (transaction-local, so pooled connections cannot leak context).
   Services reach data only through `DbService.tx`, which throws outside a context.
2. **RLS.** Policies compare `gym_id` with `app_current_gym_id()`; `ENABLE` + `FORCE`. The API
   connects as `bjj_app` (not owner, no `BYPASSRLS`); migrations run as `bjj_owner`. The API
   refuses to boot if its role could bypass RLS.
3. **Composite foreign keys** from Release 1 on: children reference `(gym_id, id)`, so a row can
   never point at another gym's row.

Non-obvious points:

- `NULLIF(current_setting('app.gym_id', true), '')`: once set on a connection, an unset GUC reads
  as `''`, and `''::uuid` raises. With NULLIF an absent context sees zero rows (fails closed).
- `user_account` is global (one person, several gyms), so it is visible to itself and to gyms where
  it holds a role. Lookup by email (login) and account creation go through `SECURITY DEFINER`
  functions, because both happen before the account is visible to the caller.
- **Password links for shared accounts.** A gym admin may issue a set-password link only for an
  account that belongs to that gym alone and is not a platform admin
  (`app_can_issue_password_link`). Without it, gym A's admin could reset the password of a coach
  who also works at gym B and log in to gym B as them.
- New tables get no access by default (no `DEFAULT PRIVILEGES`): each migration grants explicitly.

Tests: `isolation.schema.test.ts` fails if any table with `gym_id` lacks enabled+forced RLS with a
policy (the realistic regression: a new table that forgets it). `isolation.db.test.ts` checks the
policies directly as `bjj_app`; `isolation.api.test.ts` aims a gym A session at gym B's ids.
Verified to bite: replacing the `gym_role` policy with `USING (true)` made 4 DB tests fail.

Alternative rejected: a Prisma extension wrapping each query in its own transaction + set_config —
queries in one request would not share a transaction (no atomic change + audit row), and it
doubles round-trips.
