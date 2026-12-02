-- Billing rules the gym configures (defaults agreed 2026-12-02) and payment concept/source.
ALTER TABLE "gym" ADD COLUMN "due_soon_days" SMALLINT NOT NULL DEFAULT 7,
ADD COLUMN "grace_days" SMALLINT NOT NULL DEFAULT 5,
ADD COLUMN "inactive_after_days" SMALLINT NOT NULL DEFAULT 60;
ALTER TABLE "gym" ADD CONSTRAINT "gym_billing_rules_range" CHECK (
  grace_days BETWEEN 0 AND 60 AND due_soon_days BETWEEN 0 AND 60
  AND inactive_after_days BETWEEN 1 AND 365 AND inactive_after_days > grace_days);

ALTER TABLE "payment" ADD COLUMN "concept" TEXT NOT NULL DEFAULT 'membership',
ADD COLUMN "external_ref" TEXT,
ADD COLUMN "source" TEXT NOT NULL DEFAULT 'desk';
ALTER TABLE "payment" ADD CONSTRAINT "payment_concept_known"
  CHECK (concept IN ('membership', 'insurance', 'registration', 'event', 'shop', 'other'));
ALTER TABLE "payment" ADD CONSTRAINT "payment_source_known" CHECK (source IN ('desk', 'portal', 'gateway'));
-- Payments that came from an approved member report were recorded as 'desk' until now.
UPDATE "payment" p SET source = 'portal' FROM payment_report r WHERE r.payment_id = p.id;

-- One live payment per month applies to the membership only: an insurance or registration fee
-- paid the same month is a different thing, not a double charge.
DROP INDEX "payment_one_live_per_month";
CREATE UNIQUE INDEX "payment_one_live_membership_per_month" ON "payment" ("person_id", "period")
  WHERE voided_at IS NULL AND concept = 'membership';
-- bjj_app's INSERT on payment is table-wide, so it already covers the new columns.
