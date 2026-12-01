CREATE TABLE "checkin_code" (
    "code" TEXT NOT NULL,
    "gym_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "checkin_code_pkey" PRIMARY KEY ("code")
);
CREATE INDEX "checkin_code_gym_id_created_at_idx" ON "checkin_code"("gym_id", "created_at");
ALTER TABLE "checkin_code" ADD CONSTRAINT "checkin_code_gym_id_fkey" FOREIGN KEY ("gym_id") REFERENCES "gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

-- Codes are only ever created and read; old ones simply expire.
GRANT SELECT, INSERT ON "checkin_code" TO bjj_app;

ALTER TABLE "checkin_code" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "checkin_code" FORCE ROW LEVEL SECURITY;
CREATE POLICY checkin_code_tenant ON "checkin_code"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());
