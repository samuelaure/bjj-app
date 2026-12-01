-- CreateTable
CREATE TABLE "membership_plan" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "monthly_fee_cents" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "membership_plan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "membership_plan_gym_id_id_key" ON "membership_plan"("gym_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_plan_gym_id_name_key" ON "membership_plan"("gym_id", "name");

-- AddForeignKey
ALTER TABLE "membership_plan" ADD CONSTRAINT "membership_plan_gym_id_fkey" FOREIGN KEY ("gym_id") REFERENCES "gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written below: constraints, grants and row-level security (see CLAUDE rules / 0003).
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "membership_plan" ADD CONSTRAINT "membership_plan_fee_non_negative" CHECK (monthly_fee_cents >= 0);

-- No DELETE: payments reference plans' fees historically; retire a plan with active = false.
GRANT SELECT, INSERT, UPDATE ON "membership_plan" TO bjj_app;

ALTER TABLE "membership_plan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "membership_plan" FORCE ROW LEVEL SECURITY;
CREATE POLICY membership_plan_tenant ON "membership_plan"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());
