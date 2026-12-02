-- Timetable editor (2026-12-02): who teaches each class, and an optional capacity (stored and
-- shown; not enforced while bookings are only a heads-up).
ALTER TABLE "class_schedule" ADD COLUMN "capacity" SMALLINT,
ADD COLUMN "instructor_id" UUID;
ALTER TABLE "class_schedule" ADD CONSTRAINT "class_schedule_instructor_id_fkey" FOREIGN KEY ("instructor_id") REFERENCES "user_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "class_schedule" ADD CONSTRAINT "class_schedule_capacity_positive" CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 500);
-- bjj_app already has SELECT/INSERT/UPDATE on class_schedule (table-wide); classes are retired
-- with active = false, never deleted, because attendance points at them.
