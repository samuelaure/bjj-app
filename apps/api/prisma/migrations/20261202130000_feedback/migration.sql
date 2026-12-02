CREATE TABLE "feedback" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "gym_id" UUID NOT NULL,
    "recipient_user_id" UUID,
    "author_person_id" UUID,
    "body" TEXT NOT NULL,
    "created_on" DATE NOT NULL,
    "read_at" DATE,
    CONSTRAINT "feedback_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "feedback_gym_id_recipient_user_id_idx" ON "feedback"("gym_id", "recipient_user_id");
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_gym_id_fkey" FOREIGN KEY ("gym_id") REFERENCES "gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_author_same_gym" FOREIGN KEY ("gym_id", "author_person_id") REFERENCES "person"("gym_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Hand-written below.
-- ---------------------------------------------------------------------------------------------

ALTER TABLE "feedback" ADD CONSTRAINT "feedback_body_length" CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000);

-- Members write, recipients read and mark as read. No DELETE.
GRANT SELECT, INSERT ON "feedback" TO bjj_app;
GRANT UPDATE (read_at) ON "feedback" TO bjj_app;

ALTER TABLE "feedback" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "feedback" FORCE ROW LEVEL SECURITY;
CREATE POLICY feedback_tenant ON "feedback"
  USING (gym_id = app_current_gym_id()) WITH CHECK (gym_id = app_current_gym_id());

-- "Delete test data": identified messages from demo people go with them (anonymous ones have no
-- author, so they are not demo data and stay).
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
  DELETE FROM payment WHERE gym_id = g AND person_id = ANY (v_people);
  DELETE FROM person WHERE id = ANY (v_people);
  DELETE FROM gym_role WHERE gym_id = g AND is_demo;
  RETURN v_counts;
END $$;
