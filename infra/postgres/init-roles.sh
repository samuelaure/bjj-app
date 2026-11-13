#!/bin/sh
# Runs once, on first start of an empty Postgres volume (docker-entrypoint-initdb.d).
#
# Two roles, on purpose:
#   - POSTGRES_USER (bjj_owner): owns the schema, runs migrations. Superuser inside the container,
#     so it bypasses RLS — it must never be the role the API connects with.
#   - bjj_app: what the API uses. Not the table owner and no BYPASSRLS, so FORCE ROW LEVEL SECURITY
#     applies to every query it makes. Its table grants live in the migrations, not here, so they
#     stay versioned next to the tables they cover.
set -eu
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD must be set}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_password="$APP_DB_PASSWORD" -v dbname="$POSTGRES_DB" <<'SQL'
SELECT format('CREATE ROLE bjj_app LOGIN PASSWORD %L NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bjj_app')
\gexec
GRANT CONNECT ON DATABASE :"dbname" TO bjj_app;
SQL
