CREATE TABLE "demo_purge_archive" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "gym_id" UUID NOT NULL,
    "purged_by" UUID NOT NULL,
    "purged_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "payload" JSONB NOT NULL,

    CONSTRAINT "demo_purge_archive_pkey" PRIMARY KEY ("id")
);

-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

-- No grants to bjj_app: only app_purge_demo_data writes here. RLS on anyway, with the usual
-- tenant policy, so the schema test's rule holds for every table.
ALTER TABLE "demo_purge_archive" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "demo_purge_archive" FORCE ROW LEVEL SECURITY;
CREATE POLICY demo_purge_archive_tenant ON "demo_purge_archive"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());

-- "Delete test data" (admin). The one DELETE path on business tables, deliberately narrow: only
-- rows of is_demo people (and is_demo logins) of the *current* gym, copied to
-- demo_purge_archive in the same transaction first. SECURITY DEFINER because bjj_app has no
-- DELETE grant — giving it one would open every row, not just demo ones. A real person pointing
-- at a demo one (a real kid under a demo guardian) makes the FK fail and nothing is deleted,
-- which is the safe outcome.
CREATE FUNCTION app_purge_demo_data(p_actor uuid) RETURNS jsonb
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
  DELETE FROM payment WHERE gym_id = g AND person_id = ANY (v_people);
  DELETE FROM person WHERE id = ANY (v_people);
  DELETE FROM gym_role WHERE gym_id = g AND is_demo;
  RETURN v_counts;
END $$;
REVOKE ALL ON FUNCTION app_purge_demo_data(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_purge_demo_data(uuid) TO bjj_app;
