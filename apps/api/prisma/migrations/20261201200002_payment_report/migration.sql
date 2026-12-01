CREATE TYPE "payment_report_status" AS ENUM ('pending', 'approved', 'rejected');

CREATE TABLE "payment_report" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "method_id" UUID NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "note" TEXT,
    "file_name" TEXT NOT NULL,
    "file_type" TEXT NOT NULL,
    "file" BYTEA NOT NULL,
    "status" "payment_report_status" NOT NULL DEFAULT 'pending',
    "submitted_by" UUID NOT NULL,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ,
    "review_note" TEXT,
    "payment_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_report_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "payment_report_payment_id_key" ON "payment_report"("payment_id");
CREATE INDEX "payment_report_gym_id_status_idx" ON "payment_report"("gym_id", "status");
ALTER TABLE "payment_report" ADD CONSTRAINT "payment_report_person_same_gym" FOREIGN KEY ("gym_id", "person_id") REFERENCES "person"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_report" ADD CONSTRAINT "payment_report_method_same_gym" FOREIGN KEY ("gym_id", "method_id") REFERENCES "payment_method"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_report" ADD CONSTRAINT "payment_report_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "payment_report" ADD CONSTRAINT "payment_report_amount_positive" CHECK (amount_cents > 0);
-- 5 MB, matching the API's upload limit: a bigger row means something bypassed it.
ALTER TABLE "payment_report" ADD CONSTRAINT "payment_report_file_size" CHECK (octet_length(file) <= 5242880);
ALTER TABLE "payment_report" ADD CONSTRAINT "payment_report_reviewed"
  CHECK ((status = 'pending') = (reviewed_at IS NULL));

-- The submitter inserts; the desk only decides. No DELETE: a rejected report stays as history.
GRANT SELECT, INSERT ON "payment_report" TO bjj_app;
GRANT UPDATE (status, reviewed_by, reviewed_at, review_note, payment_id) ON "payment_report" TO bjj_app;

ALTER TABLE "payment_report" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_report" FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_report_tenant ON "payment_report"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());
