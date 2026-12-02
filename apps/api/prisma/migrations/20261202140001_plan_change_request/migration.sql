CREATE TABLE "plan_change_request" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "from_plan_id" UUID,
    "to_plan_id" UUID NOT NULL,
    "requested_by" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "note" TEXT,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_change_request_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "plan_change_request_gym_id_status_idx" ON "plan_change_request"("gym_id", "status");
ALTER TABLE "plan_change_request" ADD CONSTRAINT "plan_change_person_same_gym" FOREIGN KEY ("gym_id", "person_id") REFERENCES "person"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "plan_change_request" ADD CONSTRAINT "plan_change_to_plan_same_gym" FOREIGN KEY ("gym_id", "to_plan_id") REFERENCES "membership_plan"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "plan_change_request" ADD CONSTRAINT "plan_change_status_known" CHECK (status IN ('pending', 'approved', 'rejected'));
ALTER TABLE "plan_change_request" ADD CONSTRAINT "plan_change_decided_shape" CHECK ((status = 'pending') = (decided_at IS NULL));
-- At most one open request per member.
CREATE UNIQUE INDEX "plan_change_one_pending" ON "plan_change_request" (person_id) WHERE status = 'pending';

GRANT SELECT, INSERT ON "plan_change_request" TO bjj_app;
GRANT UPDATE (status, decided_by, decided_at, note) ON "plan_change_request" TO bjj_app;

ALTER TABLE "plan_change_request" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plan_change_request" FORCE ROW LEVEL SECURITY;
CREATE POLICY plan_change_request_tenant ON "plan_change_request"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());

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
  DELETE FROM payment WHERE gym_id = g AND person_id = ANY (v_people);
  DELETE FROM person WHERE id = ANY (v_people);
  DELETE FROM gym_role WHERE gym_id = g AND is_demo;
  RETURN v_counts;
END $$;
