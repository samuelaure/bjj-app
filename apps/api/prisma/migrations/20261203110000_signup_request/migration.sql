CREATE TABLE "signup_request" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "payload" JSONB NOT NULL,
    "wants_trial" BOOLEAN NOT NULL DEFAULT false,
    "terms_document_id" UUID,
    "terms_hash" TEXT,
    "ip" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "note" TEXT,
    CONSTRAINT "signup_request_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "signup_request_gym_id_status_idx" ON "signup_request"("gym_id", "status");
ALTER TABLE "signup_request" ADD CONSTRAINT "signup_request_gym_id_fkey" FOREIGN KEY ("gym_id") REFERENCES "gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "signup_request" ADD CONSTRAINT "signup_request_status_known" CHECK (status IN ('pending', 'approved', 'discarded'));
ALTER TABLE "signup_request" ADD CONSTRAINT "signup_request_decided_shape" CHECK ((status = 'pending') = (decided_at IS NULL));

-- Discarding clears the payload (data minimisation): the update grant covers it. No DELETE.
GRANT SELECT, INSERT ON "signup_request" TO bjj_app;
GRANT UPDATE (status, payload, decided_by, decided_at, note, ip, user_agent) ON "signup_request" TO bjj_app;

ALTER TABLE "signup_request" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "signup_request" FORCE ROW LEVEL SECURITY;
CREATE POLICY signup_request_tenant ON "signup_request"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());
