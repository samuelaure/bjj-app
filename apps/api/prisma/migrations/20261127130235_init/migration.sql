-- CreateEnum
CREATE TYPE "gym_status" AS ENUM ('active', 'suspended');

-- CreateEnum
CREATE TYPE "account_status" AS ENUM ('active', 'disabled');

-- CreateEnum
CREATE TYPE "gym_role_kind" AS ENUM ('admin', 'reception', 'instructor', 'member');

-- CreateTable
CREATE TABLE "gym" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact_email" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Europe/Madrid',
    "locale" TEXT NOT NULL DEFAULT 'es',
    "fee_due_day" SMALLINT NOT NULL DEFAULT 5,
    "dropout_threshold_pct" SMALLINT NOT NULL DEFAULT 50,
    "status" "gym_status" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "gym_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_account" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "email" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "password_hash" TEXT,
    "is_platform_admin" BOOLEAN NOT NULL DEFAULT false,
    "status" "account_status" NOT NULL DEFAULT 'active',
    "last_login_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "user_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gym_role" (
    "gym_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "gym_role_kind" NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gym_role_pkey" PRIMARY KEY ("gym_id","user_id","role")
);

-- CreateTable
CREATE TABLE "auth_session" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "gym_id" UUID,
    "token_hash" TEXT NOT NULL,
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "revoked_at" TIMESTAMPTZ,

    CONSTRAINT "auth_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_attempt" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "email" TEXT NOT NULL,
    "ip" TEXT,
    "succeeded" BOOLEAN NOT NULL,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_attempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_token" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_token_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "actor_user_id" UUID,
    "entity" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "gym_slug_key" ON "gym"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "user_account_email_key" ON "user_account"("email");

-- CreateIndex
CREATE INDEX "gym_role_user_id_idx" ON "gym_role"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "auth_session_token_hash_key" ON "auth_session"("token_hash");

-- CreateIndex
CREATE INDEX "auth_session_user_id_idx" ON "auth_session"("user_id");

-- CreateIndex
CREATE INDEX "login_attempt_email_at_idx" ON "login_attempt"("email", "at");

-- CreateIndex
CREATE UNIQUE INDEX "password_token_token_hash_key" ON "password_token"("token_hash");

-- CreateIndex
CREATE INDEX "password_token_user_id_idx" ON "password_token"("user_id");

-- CreateIndex
CREATE INDEX "audit_log_gym_id_entity_entity_id_idx" ON "audit_log"("gym_id", "entity", "entity_id");

-- CreateIndex
CREATE INDEX "audit_log_gym_id_at_idx" ON "audit_log"("gym_id", "at");

-- AddForeignKey
ALTER TABLE "gym_role" ADD CONSTRAINT "gym_role_gym_id_fkey" FOREIGN KEY ("gym_id") REFERENCES "gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gym_role" ADD CONSTRAINT "gym_role_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_session" ADD CONSTRAINT "auth_session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_session" ADD CONSTRAINT "auth_session_gym_id_fkey" FOREIGN KEY ("gym_id") REFERENCES "gym"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_token" ADD CONSTRAINT "password_token_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_gym_id_fkey" FOREIGN KEY ("gym_id") REFERENCES "gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================================
-- Hand-written below this line: what Prisma cannot express. Keep it with the tables it guards.
-- See docs/decisiones/0003-aislamiento-rls.md for the model.
-- ============================================================================================

ALTER TABLE "user_account" ADD CONSTRAINT "user_account_email_lowercase" CHECK (email = lower(email));
ALTER TABLE "gym" ADD CONSTRAINT "gym_fee_due_day_range" CHECK (fee_due_day BETWEEN 1 AND 28);
ALTER TABLE "gym" ADD CONSTRAINT "gym_dropout_threshold_range" CHECK (dropout_threshold_pct BETWEEN 1 AND 100);

-- Request context, set per transaction by the API with set_config(..., true).
-- NULLIF is load-bearing: once a GUC has been set on a pooled connection, reading it outside a
-- transaction that set it returns '' rather than NULL, and ''::uuid raises. With NULLIF an unset
-- context yields NULL, every policy comparison is NULL, and the query sees zero rows — fail closed.
CREATE FUNCTION app_current_gym_id() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.gym_id', true), '')::uuid $$;
CREATE FUNCTION app_current_user_id() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

-- Grants. No DEFAULT PRIVILEGES on purpose: every new table must grant bjj_app explicitly in its
-- own migration, so access is a visible decision per table rather than inherited.
GRANT USAGE ON SCHEMA public TO bjj_app;
GRANT EXECUTE ON FUNCTION app_current_gym_id(), app_current_user_id() TO bjj_app;
GRANT SELECT, INSERT, UPDATE ON "gym", "user_account", "auth_session", "login_attempt", "password_token" TO bjj_app;
-- DELETE on gym_role only: removing a role is a real revocation, not business history (the change
-- itself is recorded in audit_log).
GRANT SELECT, INSERT, UPDATE, DELETE ON "gym_role" TO bjj_app;
-- Append-only.
GRANT SELECT, INSERT ON "audit_log" TO bjj_app;

-- gym: readable by everyone (directory, no personal data); only the current gym can be updated.
-- INSERT is open at the DB level because creating a tenant happens before any tenant context
-- exists; it is restricted to platform admins in the API.
ALTER TABLE "gym" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gym" FORCE ROW LEVEL SECURITY;
CREATE POLICY gym_read ON "gym" FOR SELECT USING (true);
CREATE POLICY gym_create ON "gym" FOR INSERT WITH CHECK (true);
CREATE POLICY gym_update_own ON "gym" FOR UPDATE
  USING (id = app_current_gym_id()) WITH CHECK (id = app_current_gym_id());

-- gym_role: the tenant sees its own rows; a user also sees their own roles in every gym (login
-- needs that to list gyms to choose from).
ALTER TABLE "gym_role" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gym_role" FORCE ROW LEVEL SECURITY;
CREATE POLICY gym_role_tenant ON "gym_role"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());
CREATE POLICY gym_role_self_read ON "gym_role" FOR SELECT USING (user_id = app_current_user_id());

-- user_account is global (one person, several gyms), so it cannot be filtered by gym_id directly:
-- an account is visible to itself, and to a gym where it holds a role. Creation and lookup by
-- email go through the SECURITY DEFINER functions below, because both happen before the account
-- is visible to anyone.
ALTER TABLE "user_account" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_account" FORCE ROW LEVEL SECURITY;
CREATE POLICY user_account_self ON "user_account"
  USING (id = app_current_user_id()) WITH CHECK (id = app_current_user_id());
CREATE POLICY user_account_tenant_read ON "user_account" FOR SELECT
  USING (EXISTS (SELECT 1 FROM "gym_role" r WHERE r.user_id = "user_account".id AND r.gym_id = app_current_gym_id()));

ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_log" FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_log_tenant ON "audit_log"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());

-- auth_session, login_attempt, password_token: deliberately not RLS-protected. They hold no tenant
-- data (sessions store only a token hash) and are looked up by token hash or email before any
-- context exists. The isolation schema test carries the explicit exemption for auth_session.

-- Login: find an account by email without making every account readable.
CREATE FUNCTION app_find_login_account(p_email text)
  RETURNS TABLE (id uuid, password_hash text, status account_status, is_platform_admin boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$ SELECT id, password_hash, status, is_platform_admin FROM user_account WHERE email = lower(p_email) $$;

-- Staff creation / gym creation: returns the existing account if the email is already registered
-- (same person in a second gym), otherwise creates it. Returns only the id, so a gym admin cannot
-- use it to read another gym's user.
CREATE FUNCTION app_ensure_account(p_email text, p_display_name text)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO user_account (email, display_name, updated_at)
  VALUES (lower(p_email), p_display_name, now())
  ON CONFLICT (email) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    SELECT id INTO v_id FROM user_account WHERE email = lower(p_email);
  END IF;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION app_find_login_account(text), app_ensure_account(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_find_login_account(text), app_ensure_account(text, text) TO bjj_app;

-- Whether the current gym may issue a password setup/reset link for an account. Only when the
-- account belongs to the current gym and to no other, and is not a platform admin: user accounts
-- are global, so without this a gym admin could reset the password of someone who also belongs to
-- another gym and log in there as them. Needs SECURITY DEFINER because RLS hides the other gym's
-- roles from the caller — which is exactly the information this decision depends on.
CREATE FUNCTION app_can_issue_password_link(p_user_id uuid)
  RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
  SELECT app_current_gym_id() IS NOT NULL
     AND NOT (SELECT is_platform_admin FROM user_account WHERE id = p_user_id)
     AND EXISTS (SELECT 1 FROM gym_role WHERE user_id = p_user_id AND gym_id = app_current_gym_id())
     AND NOT EXISTS (SELECT 1 FROM gym_role WHERE user_id = p_user_id AND gym_id <> app_current_gym_id())
$$;
REVOKE ALL ON FUNCTION app_can_issue_password_link(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_can_issue_password_link(uuid) TO bjj_app;
