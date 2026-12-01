-- CreateEnum
CREATE TYPE "class_audience" AS ENUM ('adults', 'kids', 'all');

-- CreateTable
CREATE TABLE "class_schedule" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "audience" "class_audience" NOT NULL,
    "weekday" SMALLINT NOT NULL,
    "start_minute" SMALLINT NOT NULL,
    "end_minute" SMALLINT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "class_schedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "class_schedule_gym_id_weekday_idx" ON "class_schedule"("gym_id", "weekday");

-- CreateIndex
CREATE UNIQUE INDEX "class_schedule_gym_id_id_key" ON "class_schedule"("gym_id", "id");

-- AddForeignKey
ALTER TABLE "class_schedule" ADD CONSTRAINT "class_schedule_gym_id_fkey" FOREIGN KEY ("gym_id") REFERENCES "gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "class_schedule" ADD CONSTRAINT "class_schedule_weekday_range" CHECK (weekday BETWEEN 1 AND 7);
ALTER TABLE "class_schedule" ADD CONSTRAINT "class_schedule_minutes_range"
  CHECK (start_minute BETWEEN 0 AND 1439 AND end_minute BETWEEN 1 AND 1440 AND end_minute > start_minute);

-- No DELETE: attendance references classes; retire one with active = false.
GRANT SELECT, INSERT, UPDATE ON "class_schedule" TO bjj_app;

ALTER TABLE "class_schedule" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "class_schedule" FORCE ROW LEVEL SECURITY;
CREATE POLICY class_schedule_tenant ON "class_schedule"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());
