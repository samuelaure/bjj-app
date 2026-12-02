-- Block A (2026-12-02): gym-entered settings, payment-method details, weekly allowance, one
-- e-mail per member.

ALTER TABLE "gym" ADD COLUMN "insurance_cents" INTEGER;
ALTER TABLE "gym" ADD CONSTRAINT "gym_insurance_non_negative" CHECK (insurance_cents IS NULL OR insurance_cents >= 0);

ALTER TABLE "membership_plan" ADD COLUMN "classes_per_week" SMALLINT;
ALTER TABLE "membership_plan" ADD CONSTRAINT "membership_plan_classes_per_week_range"
  CHECK (classes_per_week IS NULL OR classes_per_week BETWEEN 1 AND 14);

ALTER TABLE "payment_method" ADD COLUMN "details" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'other';
ALTER TABLE "payment_method" ADD CONSTRAINT "payment_method_kind_known"
  CHECK (kind IN ('cash', 'bizum', 'transfer', 'other'));
-- The three methods every gym was given on 2026-12-01 get their kind from their name.
UPDATE "payment_method" SET kind = 'cash' WHERE name = 'Efectivo';
UPDATE "payment_method" SET kind = 'bizum' WHERE name = 'Bizum';
UPDATE "payment_method" SET kind = 'transfer' WHERE name = 'Transferencia';

-- One e-mail per member. Until now "create access" stored the e-mail on the login only, so the
-- member's record showed none (3 of the first 4 real members, seen in production 2026-12-02).
-- Copy it over where the record has none; where both exist they already match (checked).
UPDATE "person" p SET email = u.email
  FROM user_account u WHERE u.id = p.user_id AND p.email IS NULL;

-- The desk edits a staff member's or member's login (name, e-mail). user_account is writable only
-- by its owner under RLS, so this goes through the same rule as password links: only an account
-- that belongs to the current gym and to no other, and is not a platform admin — otherwise one
-- gym could take over an account another gym also uses.
CREATE FUNCTION app_update_account(p_user_id uuid, p_display_name text, p_email text)
  RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
BEGIN
  IF NOT app_can_issue_password_link(p_user_id) THEN
    RAISE EXCEPTION 'app_update_account: account not editable from this gym' USING ERRCODE = '42501';
  END IF;
  UPDATE user_account
     SET display_name = coalesce(p_display_name, display_name),
         email = coalesce(lower(p_email), email),
         updated_at = now()
   WHERE id = p_user_id;
END $$;
REVOKE ALL ON FUNCTION app_update_account(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_update_account(uuid, text, text) TO bjj_app;
