-- CSV import of the notebook (docs/plan-2026-12-09.md): "paid up to" from the notebook becomes an
-- `opening` adjustment — months the member owes nothing for, recorded before the app existed.
-- Not a payment (no amount, no method, never counted as money) and not a "not charged" waiver.
-- Existing rows are 'waiver' or 'pause', so widening the check needs no backfill.
ALTER TABLE "membership_adjustment" DROP CONSTRAINT "membership_adjustment_kind_known";
ALTER TABLE "membership_adjustment" ADD CONSTRAINT "membership_adjustment_kind_known"
  CHECK (kind IN ('waiver', 'pause', 'opening'));
