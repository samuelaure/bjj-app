CREATE TABLE "email_log" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "to_address" TEXT NOT NULL,
    "person_id" UUID,
    "ref" TEXT,
    "subject" TEXT NOT NULL,
    "body" TEXT,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "provider_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "email_log_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "email_log_gym_id_created_at_idx" ON "email_log"("gym_id", "created_at");
CREATE INDEX "email_log_person_id_type_ref_idx" ON "email_log"("person_id", "type", "ref");
ALTER TABLE "email_log" ADD CONSTRAINT "email_log_gym_id_fkey" FOREIGN KEY ("gym_id") REFERENCES "gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "email_log" ADD CONSTRAINT "email_log_person_same_gym" FOREIGN KEY ("gym_id", "person_id") REFERENCES "person"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "email_log" ADD CONSTRAINT "email_log_status_known" CHECK (status IN ('sent', 'logged', 'skipped', 'failed'));

-- A log: written and read, never changed or removed by the app.
GRANT SELECT, INSERT ON "email_log" TO bjj_app;

ALTER TABLE "email_log" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "email_log" FORCE ROW LEVEL SECURITY;
CREATE POLICY email_log_tenant ON "email_log"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());

-- "Delete test data": demo people's e-mail log entries go with them.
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
    'membership_adjustment', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM membership_adjustment x WHERE x.gym_id = g AND x.person_id = ANY (v_people)),
    'terms_acceptance', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM terms_acceptance x WHERE x.gym_id = g AND x.person_id = ANY (v_people)),
    'feedback', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM feedback x WHERE x.gym_id = g AND x.author_person_id = ANY (v_people)),
    'plan_change_request', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM plan_change_request x WHERE x.gym_id = g AND x.person_id = ANY (v_people)),
    'email_log', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM email_log x WHERE x.gym_id = g AND x.person_id = ANY (v_people)),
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
  DELETE FROM membership_adjustment WHERE gym_id = g AND person_id = ANY (v_people);
  DELETE FROM terms_acceptance WHERE gym_id = g AND person_id = ANY (v_people);
  DELETE FROM feedback WHERE gym_id = g AND author_person_id = ANY (v_people);
  DELETE FROM plan_change_request WHERE gym_id = g AND person_id = ANY (v_people);
  DELETE FROM email_log WHERE gym_id = g AND person_id = ANY (v_people);
  DELETE FROM payment WHERE gym_id = g AND person_id = ANY (v_people);
  DELETE FROM person WHERE id = ANY (v_people);
  DELETE FROM gym_role WHERE gym_id = g AND is_demo;
  RETURN v_counts;
END $$;
