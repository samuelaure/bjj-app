#!/bin/sh
# Proves the latest backup restores. Run weekly by .github/workflows/restore-test.yml, off the
# server, with the age private key that never lives on the server.
#
#   restore-test.sh <env>        e.g. production
#
# Needs: rclone remote "r2" (env RCLONE_CONFIG_R2_*), R2_BUCKET, AGE_IDENTITY_FILE, libpq env
# (PGHOST/PGUSER/PGPASSWORD) pointing at an EMPTY throwaway Postgres 18.
#
# Fails (non-zero) when: no backup, newest backup older than MAX_AGE_HOURS (the nightly job
# stopped), decryption or restore fails, migrations table missing, or any table's row count
# differs from the manifest written at backup time.
set -eu

env_name="${1:?usage: restore-test.sh <env>}"
: "${R2_BUCKET:?}" "${AGE_IDENTITY_FILE:?}"
max_age_hours="${MAX_AGE_HOURS:-36}"
src="r2:${R2_BUCKET}/${env_name}/daily"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

latest=$(rclone lsf --files-only --include '*.dump.age' "$src" | sort | tail -n 1)
[ -n "$latest" ] || { echo "no backups found in $src" >&2; exit 1; }
name="${latest%.dump.age}"
echo "latest backup: $name"

# Name carries the UTC timestamp: bjj-<env>-YYYYMMDDTHHMMSSZ
stamp=$(echo "$name" | sed -E 's/.*-([0-9]{8})T([0-9]{2})([0-9]{2})([0-9]{2})Z$/\1 \2:\3:\4/')
backup_epoch=$(date -u -d "$(echo "$stamp" | sed -E 's/^([0-9]{4})([0-9]{2})([0-9]{2})/\1-\2-\3/')" +%s)
age_hours=$(( ($(date -u +%s) - backup_epoch) / 3600 ))
echo "backup age: ${age_hours}h (max ${max_age_hours}h)"
[ "$age_hours" -le "$max_age_hours" ] || { echo "newest backup is too old: the nightly job has stopped" >&2; exit 1; }

rclone copyto "$src/$name.dump.age" "$work/dump.age"
rclone copyto "$src/$name.manifest.json" "$work/manifest.json"
age -d -i "$AGE_IDENTITY_FILE" -o "$work/dump" "$work/dump.age"

createdb restore_test
pg_restore --no-owner --no-privileges --exit-on-error -d restore_test "$work/dump"

migrations=$(psql -At -d restore_test -c 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL')
echo "applied migrations in backup: $migrations"
[ "$migrations" -gt 0 ] || { echo "no applied migrations in restored database" >&2; exit 1; }

psql -At -d restore_test -c "
  SELECT coalesce(json_object_agg(t.relname, t.n ORDER BY t.relname), '{}')
  FROM (SELECT c.relname,
               (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]::text::bigint AS n
        FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace) t" \
  > "$work/restored.json"

# Same SQL on both sides produces byte-identical JSON when the counts match.
if ! cmp -s "$work/manifest.json" "$work/restored.json"; then
  echo "row counts differ" >&2
  echo "manifest: $(cat "$work/manifest.json")" >&2
  echo "restored: $(cat "$work/restored.json")" >&2
  exit 1
fi
echo "restore ok: row counts match manifest $(cat "$work/manifest.json")"
