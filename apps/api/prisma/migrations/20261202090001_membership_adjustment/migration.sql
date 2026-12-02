CREATE TABLE "membership_adjustment" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "period" DATE NOT NULL,
    "months" SMALLINT NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMPTZ,
    "void_reason" TEXT,

    CONSTRAINT "membership_adjustment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "membership_adjustment_person_id_idx" ON "membership_adjustment"("person_id");
ALTER TABLE "membership_adjustment" ADD CONSTRAINT "membership_adjustment_gym_id_fkey" FOREIGN KEY ("gym_id") REFERENCES "gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "membership_adjustment" ADD CONSTRAINT "membership_adjustment_person_same_gym" FOREIGN KEY ("gym_id", "person_id") REFERENCES "person"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "membership_adjustment" ADD CONSTRAINT "membership_adjustment_kind_known" CHECK (kind IN ('waiver', 'pause'));
ALTER TABLE "membership_adjustment" ADD CONSTRAINT "membership_adjustment_months_range" CHECK (months BETWEEN 1 AND 120);
ALTER TABLE "membership_adjustment" ADD CONSTRAINT "membership_adjustment_period_month_start" CHECK (period = date_trunc('month', period)::date);
ALTER TABLE "membership_adjustment" ADD CONSTRAINT "membership_adjustment_reason_not_blank" CHECK (btrim(reason) <> '');
ALTER TABLE "membership_adjustment" ADD CONSTRAINT "membership_adjustment_void_has_reason"
  CHECK ((voided_at IS NULL AND void_reason IS NULL) OR (voided_at IS NOT NULL AND void_reason IS NOT NULL));

-- Business history: insert, and update only to void.
GRANT SELECT, INSERT ON "membership_adjustment" TO bjj_app;
GRANT UPDATE (voided_at, void_reason) ON "membership_adjustment" TO bjj_app;

ALTER TABLE "membership_adjustment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "membership_adjustment" FORCE ROW LEVEL SECURITY;
CREATE POLICY membership_adjustment_tenant ON "membership_adjustment"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());

-- "Delete test data" must take demo people's adjustments too, or their FK blocks the purge.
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
  DELETE FROM payment WHERE gym_id = g AND person_id = ANY (v_people);
  DELETE FROM person WHERE id = ANY (v_people);
  DELETE FROM gym_role WHERE gym_id = g AND is_demo;
  RETURN v_counts;
END $$;
