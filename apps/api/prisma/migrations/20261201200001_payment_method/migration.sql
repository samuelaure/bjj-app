CREATE TABLE "payment_method" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "payment_method_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "payment_method_gym_id_id_key" ON "payment_method"("gym_id", "id");
CREATE UNIQUE INDEX "payment_method_gym_id_name_key" ON "payment_method"("gym_id", "name");
ALTER TABLE "payment_method" ADD CONSTRAINT "payment_method_gym_id_fkey" FOREIGN KEY ("gym_id") REFERENCES "gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment" ADD COLUMN "method_id" UUID;
ALTER TABLE "payment" ADD CONSTRAINT "payment_method_same_gym" FOREIGN KEY ("gym_id", "method_id") REFERENCES "payment_method"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "payment_method" ADD CONSTRAINT "payment_method_name_not_blank" CHECK (btrim(name) <> '');

-- Deactivated, never deleted: old payments keep pointing at their method.
GRANT SELECT, INSERT, UPDATE ON "payment_method" TO bjj_app;

ALTER TABLE "payment_method" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_method" FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_method_tenant ON "payment_method"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());

-- Every existing gym starts with three methods, and existing payments (all recorded at the desk
-- as cash until now) are backfilled to cash so none is left without a method.
INSERT INTO "payment_method" (gym_id, name, updated_at) SELECT id, 'Efectivo', now() FROM gym;
INSERT INTO "payment_method" (gym_id, name, updated_at) SELECT id, 'Bizum', now() FROM gym;
INSERT INTO "payment_method" (gym_id, name, updated_at) SELECT id, 'Transferencia', now() FROM gym;
UPDATE "payment" p SET method_id = m.id
  FROM payment_method m WHERE m.gym_id = p.gym_id AND m.name = 'Efectivo';
