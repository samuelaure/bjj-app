-- Plans with a minimum stay, a registration fee, and when each member's plan started.
ALTER TABLE "gym" ADD COLUMN "registration_cents" INTEGER;
ALTER TABLE "gym" ADD CONSTRAINT "gym_registration_non_negative" CHECK (registration_cents IS NULL OR registration_cents >= 0);
ALTER TABLE "membership_plan" ADD COLUMN "min_commitment_months" SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE "membership_plan" ADD CONSTRAINT "membership_plan_commitment_range" CHECK (min_commitment_months BETWEEN 0 AND 24);
ALTER TABLE "person" ADD COLUMN "plan_started_on" DATE;
-- Backfill: with no record of when the plan was chosen, the joining date is the best known start.
UPDATE "person" SET plan_started_on = joined_on WHERE plan_id IS NOT NULL;
