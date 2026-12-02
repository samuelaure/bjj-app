-- CreateTable
CREATE TABLE "terms_document" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "plan_id" UUID,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "body_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ,

CONSTRAINT "terms_document_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "terms_document_gym_id_plan_id_idx" ON "terms_document"("gym_id", "plan_id");

-- CreateIndex
CREATE UNIQUE INDEX "terms_document_gym_id_id_key" ON "terms_document"("gym_id", "id");

-- AddForeignKey
ALTER TABLE "terms_document" ADD CONSTRAINT "terms_document_gym_id_fkey" FOREIGN KEY ("gym_id") REFERENCES "gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "terms_document" ADD CONSTRAINT "terms_document_plan_same_gym" FOREIGN KEY ("gym_id", "plan_id") REFERENCES "membership_plan"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "terms_document" ADD CONSTRAINT "terms_document_status_known" CHECK (status IN ('draft', 'approved'));
ALTER TABLE "terms_document" ADD CONSTRAINT "terms_document_approved_shape"
  CHECK ((status = 'approved') = (approved_at IS NOT NULL AND approved_by IS NOT NULL));
-- One row per version, per scope (general = no plan, or one plan).
CREATE UNIQUE INDEX "terms_document_one_version" ON "terms_document"
  (gym_id, coalesce(plan_id, '00000000-0000-0000-0000-000000000000'::uuid), version);

-- The text never changes after it is written (a change is a new version): only the approval
-- columns are updatable. No DELETE.
GRANT SELECT, INSERT ON "terms_document" TO bjj_app;
GRANT UPDATE (status, approved_by, approved_at) ON "terms_document" TO bjj_app;

ALTER TABLE "terms_document" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "terms_document" FORCE ROW LEVEL SECURITY;
CREATE POLICY terms_document_tenant ON "terms_document"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());
