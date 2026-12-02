-- Personal QR for attendance (instructor scans the member's code — app or printed card for kids).
-- A volatile default is evaluated per row on ADD COLUMN, so every existing person gets their own
-- token here (the backfill), and new people get one on insert with no application code.
ALTER TABLE "person" ADD COLUMN "checkin_token" TEXT NOT NULL DEFAULT replace((gen_random_uuid())::text, '-'::text, ''::text);
CREATE UNIQUE INDEX "person_checkin_token_key" ON "person"("checkin_token");

-- Third way into the same attendance record: 'scan' (instructor read the member's personal QR).
ALTER TABLE "attendance" DROP CONSTRAINT "attendance_source_known";
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_source_known" CHECK (source IN ('desk', 'qr', 'scan'));
