-- Real members from 2026-12-01: demo marking, per-member billing day, plan periods, portal link.

-- A plan's price now covers its period (1/3/6/12 months), so the old name lies. RENAME, not the
-- DROP + ADD Prisma generates: that would throw every existing price away.
ALTER TABLE "membership_plan" RENAME COLUMN "monthly_fee_cents" TO "fee_cents";
ALTER TABLE "membership_plan" ADD COLUMN "period_months" SMALLINT NOT NULL DEFAULT 1;
ALTER TABLE "membership_plan" ADD CONSTRAINT "membership_plan_period_months"
  CHECK (period_months IN (1, 3, 6, 12));

ALTER TABLE "gym_role" ADD COLUMN "is_demo" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "payment" ADD COLUMN "months_covered" SMALLINT NOT NULL DEFAULT 1;
ALTER TABLE "payment" ADD CONSTRAINT "payment_months_covered_range" CHECK (months_covered BETWEEN 1 AND 12);

ALTER TABLE "person" ADD COLUMN "billing_day" SMALLINT,
ADD COLUMN "is_demo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "user_id" UUID;
ALTER TABLE "person" ADD CONSTRAINT "person_billing_day_range" CHECK (billing_day BETWEEN 1 AND 28);
CREATE UNIQUE INDEX "person_gym_id_user_id_key" ON "person"("gym_id", "user_id");
ALTER TABLE "person" ADD CONSTRAINT "person_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill, so no row keeps the old meaning. Everything in the gym "demo" so far was seeded by
-- `cli.js seed-demo` (checked in production on 2026-12-01: no change made through the UI), and the
-- seeded test logins are the @demo.test accounts.
-- Belt and braces: the seed writes no audit rows, the UI always does — so anyone with an audited
-- 'create' was entered by a person and is real, whatever gym it is in.
UPDATE "person" p SET is_demo = true
  WHERE p.gym_id IN (SELECT id FROM gym WHERE slug = 'demo')
    AND NOT EXISTS (SELECT 1 FROM audit_log a
                    WHERE a.entity = 'person' AND a.action = 'create' AND a.entity_id = p.id::text);
UPDATE "gym_role" r SET is_demo = true
  FROM user_account u WHERE u.id = r.user_id AND u.email LIKE '%@demo.test'
  AND r.gym_id IN (SELECT id FROM gym WHERE slug = 'demo');
-- Members with a plan get a billing day: the gym's due day, the rule every payment so far used.
UPDATE "person" p SET billing_day = g.fee_due_day
  FROM gym g WHERE g.id = p.gym_id AND p.kind IN ('adult', 'kid') AND p.plan_id IS NOT NULL;
