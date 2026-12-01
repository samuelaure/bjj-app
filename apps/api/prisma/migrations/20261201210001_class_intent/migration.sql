CREATE TABLE "class_intent" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "schedule_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "class_date" DATE NOT NULL,
    "going" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "class_intent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "class_intent_gym_id_class_date_idx" ON "class_intent"("gym_id", "class_date");
CREATE UNIQUE INDEX "class_intent_schedule_id_person_id_class_date_key" ON "class_intent"("schedule_id", "person_id", "class_date");
ALTER TABLE "class_intent" ADD CONSTRAINT "class_intent_schedule_same_gym" FOREIGN KEY ("gym_id", "schedule_id") REFERENCES "class_schedule"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "class_intent" ADD CONSTRAINT "class_intent_person_same_gym" FOREIGN KEY ("gym_id", "person_id") REFERENCES "person"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

-- Withdrawing sets going = false; no DELETE, like attendance.
GRANT SELECT, INSERT, UPDATE ON "class_intent" TO bjj_app;

ALTER TABLE "class_intent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "class_intent" FORCE ROW LEVEL SECURITY;
CREATE POLICY class_intent_tenant ON "class_intent"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());

-- "Delete test data" must also take demo people's intents, or their FK blocks the purge.
CREATE OR REPLACE FUNCTION app_purge_demo_data(p_actor uuid) RETURNS jsonb
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  g uuid := app_current_gym_id();
  v_people uuid[];
  v_counts jsonb;
BEGIN
  IF g IS NULL THEN RAISE EXCEPTION 'app_purge_demo_data: no gym context'; END IF;
  SELECT coalesce(array_agg(id), '{}') INTO v_people FROM person WHERE gym_id = g AND is_demo;

  INSERT INTO demo_purge_archive (gym_id, purged_by, payload)
  SELECT g, p_actor, jsonb_build_object(
    'person', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM person x WHERE x.id = ANY (v_people)),
    'attendance', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM attendance x WHERE x.gym_id = g AND x.person_id = ANY (v_people)),
    'class_intent', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM class_intent x WHERE x.gym_id = g AND x.person_id = ANY (v_people)),
    'payment', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM payment x WHERE x.gym_id = g AND x.person_id = ANY (v_people)),
    'payment_report', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM payment_report x WHERE x.gym_id = g AND x.person_id = ANY (v_people)),
    'gym_role', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM gym_role x WHERE x.gym_id = g AND x.is_demo)
  );

  SELECT jsonb_build_object(
    'people', cardinality(v_people),
    'attendance', (SELECT count(*) FROM attendance WHERE gym_id = g AND person_id = ANY (v_people)),
    'payments', (SELECT count(*) FROM payment WHERE gym_id = g AND person_id = ANY (v_people)),
    'logins', (SELECT count(*) FROM gym_role WHERE gym_id = g AND is_demo)
  ) INTO v_counts;

  DELETE FROM payment_report WHERE gym_id = g AND person_id = ANY (v_people);
  DELETE FROM attendance WHERE gym_id = g AND person_id = ANY (v_people);
  DELETE FROM class_intent WHERE gym_id = g AND person_id = ANY (v_people);
  DELETE FROM payment WHERE gym_id = g AND person_id = ANY (v_people);
  DELETE FROM person WHERE id = ANY (v_people);
  DELETE FROM gym_role WHERE gym_id = g AND is_demo;
  RETURN v_counts;
END $$;
