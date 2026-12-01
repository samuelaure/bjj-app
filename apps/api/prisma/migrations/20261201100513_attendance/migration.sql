-- CreateTable
CREATE TABLE "attendance" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "schedule_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "class_date" DATE NOT NULL,
    "present" BOOLEAN NOT NULL DEFAULT true,
    "marked_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "attendance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attendance_gym_id_class_date_idx" ON "attendance"("gym_id", "class_date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_schedule_id_person_id_class_date_key" ON "attendance"("schedule_id", "person_id", "class_date");

-- AddForeignKey
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_schedule_same_gym" FOREIGN KEY ("gym_id", "schedule_id") REFERENCES "class_schedule"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_person_same_gym" FOREIGN KEY ("gym_id", "person_id") REFERENCES "person"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

-- No DELETE: un-marking is present = false (see schema.prisma).
GRANT SELECT, INSERT, UPDATE ON "attendance" TO bjj_app;

ALTER TABLE "attendance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "attendance" FORCE ROW LEVEL SECURITY;
CREATE POLICY attendance_tenant ON "attendance"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());
