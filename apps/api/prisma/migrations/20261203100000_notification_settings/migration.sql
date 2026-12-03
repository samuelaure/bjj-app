-- Per-gym e-mail switches (merged over code defaults) and the daily pass marker.
ALTER TABLE "gym" ADD COLUMN     "notification_settings" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "notifications_ran_on" DATE;
