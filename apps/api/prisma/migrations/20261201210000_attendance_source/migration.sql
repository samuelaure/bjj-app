-- How a mark was made: "desk" (staff tapped the name — every existing row) or "qr" (the member
-- scanned the reception code). The instructor's roster shows the difference.
ALTER TABLE "attendance" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'desk';
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_source_known" CHECK (source IN ('desk', 'qr'));
-- bjj_app's UPDATE on attendance was granted on the whole table, so it already covers source.
