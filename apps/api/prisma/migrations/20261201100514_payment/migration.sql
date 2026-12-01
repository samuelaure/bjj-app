-- CreateTable
CREATE TABLE "payment" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "period" DATE NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "paid_on" DATE NOT NULL,
    "recorded_by" UUID NOT NULL,
    "voided_at" TIMESTAMPTZ,
    "void_reason" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_gym_id_period_idx" ON "payment"("gym_id", "period");

-- CreateIndex
CREATE INDEX "payment_person_id_idx" ON "payment"("person_id");

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_person_same_gym" FOREIGN KEY ("gym_id", "person_id") REFERENCES "person"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "payment" ADD CONSTRAINT "payment_amount_non_negative" CHECK (amount_cents >= 0);
ALTER TABLE "payment" ADD CONSTRAINT "payment_period_month_start" CHECK (period = date_trunc('month', period)::date);
ALTER TABLE "payment" ADD CONSTRAINT "payment_void_has_reason"
  CHECK ((voided_at IS NULL AND void_reason IS NULL) OR (voided_at IS NOT NULL AND void_reason IS NOT NULL));

-- At most one live payment per member and month: a double tap on "cobrar" must not charge twice.
-- Partial, so Prisma cannot express it; it lives here only.
CREATE UNIQUE INDEX "payment_one_live_per_month" ON "payment" ("person_id", "period") WHERE voided_at IS NULL;

-- No DELETE, and UPDATE only to void: corrections are a voided row plus a new one.
GRANT SELECT, INSERT ON "payment" TO bjj_app;
GRANT UPDATE (voided_at, void_reason) ON "payment" TO bjj_app;

ALTER TABLE "payment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment" FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_tenant ON "payment"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());
