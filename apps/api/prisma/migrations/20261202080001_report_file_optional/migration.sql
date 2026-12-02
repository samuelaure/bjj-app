-- Cash reported from the portal needs no receipt (it was handed over in person), so the file is
-- optional — but all three columns are present together or absent together.
ALTER TABLE "payment_report" ALTER COLUMN "file" DROP NOT NULL,
ALTER COLUMN "file_name" DROP NOT NULL,
ALTER COLUMN "file_type" DROP NOT NULL;
ALTER TABLE "payment_report" ADD CONSTRAINT "payment_report_file_all_or_none"
  CHECK ((file IS NULL) = (file_name IS NULL) AND (file IS NULL) = (file_type IS NULL));
