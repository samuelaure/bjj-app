-- CreateEnum
CREATE TYPE "person_kind" AS ENUM ('adult', 'kid', 'guardian');

-- CreateEnum
CREATE TYPE "belt" AS ENUM ('white', 'grey', 'yellow', 'orange', 'green', 'blue', 'purple', 'brown', 'black');

-- CreateTable
CREATE TABLE "person" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "kind" "person_kind" NOT NULL,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "birth_date" DATE,
    "belt" "belt",
    "stripes" SMALLINT NOT NULL DEFAULT 0,
    "plan_id" UUID,
    "guardian_id" UUID,
    "joined_on" DATE NOT NULL DEFAULT CURRENT_DATE,
    "archived_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "person_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "person_gym_id_kind_idx" ON "person"("gym_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "person_gym_id_id_key" ON "person"("gym_id", "id");

-- AddForeignKey
ALTER TABLE "person" ADD CONSTRAINT "person_gym_id_fkey" FOREIGN KEY ("gym_id") REFERENCES "gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

-- Composite FKs (declared in schema.prisma too, so Prisma does not see drift): the plan and the
-- guardian must belong to the person's own gym, so a bug in the API can't link across tenants.
-- A single-column FK would only prove the row exists in *some* gym.
ALTER TABLE "person" ADD CONSTRAINT "person_plan_same_gym" FOREIGN KEY ("gym_id", "plan_id") REFERENCES "membership_plan"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "person" ADD CONSTRAINT "person_guardian_same_gym" FOREIGN KEY ("gym_id", "guardian_id") REFERENCES "person"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "person" ADD CONSTRAINT "person_stripes_range" CHECK (stripes BETWEEN 0 AND 4);
-- Guardians are contacts, not members: no belt, plan, guardian or stripes.
ALTER TABLE "person" ADD CONSTRAINT "person_guardian_shape" CHECK (
  kind <> 'guardian' OR (belt IS NULL AND plan_id IS NULL AND guardian_id IS NULL AND stripes = 0));
-- Members always have a belt; kids always have a guardian; adults never do.
ALTER TABLE "person" ADD CONSTRAINT "person_member_belt" CHECK (kind = 'guardian' OR belt IS NOT NULL);
ALTER TABLE "person" ADD CONSTRAINT "person_kid_guardian" CHECK (kind <> 'kid' OR guardian_id IS NOT NULL);
ALTER TABLE "person" ADD CONSTRAINT "person_adult_no_guardian" CHECK (kind <> 'adult' OR guardian_id IS NULL);
-- Same split as ADULT_BELTS / KID_BELTS in packages/shared/src/members.ts.
ALTER TABLE "person" ADD CONSTRAINT "person_belt_for_kind" CHECK (
  belt IS NULL
  OR (kind = 'adult' AND belt IN ('white', 'blue', 'purple', 'brown', 'black'))
  OR (kind = 'kid' AND belt IN ('white', 'grey', 'yellow', 'orange', 'green')));

-- No DELETE: a member leaves by archived_at; their attendance and payments stay as history.
GRANT SELECT, INSERT, UPDATE ON "person" TO bjj_app;

ALTER TABLE "person" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "person" FORCE ROW LEVEL SECURITY;
CREATE POLICY person_tenant ON "person"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());
