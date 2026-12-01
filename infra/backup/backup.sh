#!/bin/sh
# Nightly encrypted backup to Cloudflare R2. Runs inside the backup container (crond).
#
# Shape, learned from the naŭ backup that "succeeded" for weeks while protecting nothing:
#   dump → encrypt → upload → verify the uploaded copy by checksum → only then report success.
# Any failure pings healthchecks.io /fail; a run that never happens is caught by healthchecks.io
# itself (no ping within the grace period) — the server cannot report that it did not run.
#
# Never deletes anything: retention is an R2 lifecycle rule (daily/ 30 days, monthly/ 365 days),
# so a compromised server holding these credentials still cannot erase the history.
set -eu
set -o pipefail

: "${BJJ_ENV:?}" "${AGE_RECIPIENT:?}" "${R2_BUCKET:?}"

# The healthchecks.io ping is optional since 2026-12-01: real members were loaded the same night
# the URLs were still pending, and a backup that runs unmonitored beats no backup. Without it a
# failure only reaches the container log — set BACKUP_HC_PING_URL as soon as it exists.
HC_PING_URL="${HC_PING_URL:-}"
[ -n "$HC_PING_URL" ] || echo "WARNING: HC_PING_URL is not set; this run is not monitored." >&2
ping() {
  [ -n "$HC_PING_URL" ] || return 0
  curl -fsS -m 10 --retry 3 -o /dev/null "${HC_PING_URL}$1" || true
}
fail() {
  echo "BACKUP FAILED: $1" >&2
  exit 1
}

# One exit path for every failure, named or not: busybox ash has no ERR trap, so anything that
# trips `set -e` without an explicit `|| fail` would otherwise exit silently — the exact failure
# mode this script exists to prevent. Success is a flag set on the last line.
ok=0
work=$(mktemp -d)
finish() {
  rm -rf "$work"
  if [ "$ok" -ne 1 ]; then ping /fail; fi
}
trap finish EXIT

ping /start
ts=$(date -u +%Y%m%dT%H%M%SZ)
name="bjj-${BJJ_ENV}-${ts}"

# Table row counts, taken just before the dump. The weekly restore test compares the restored
# database against these. At 03:00 nothing writes, so the counts and the dump agree; a mismatch
# there is a real finding, not noise.
psql -At -v ON_ERROR_STOP=1 -c "
  SELECT coalesce(json_object_agg(t.relname, t.n ORDER BY t.relname), '{}')
  FROM (SELECT c.relname,
               (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]::text::bigint AS n
        FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace) t" \
  > "$work/$name.manifest.json" || fail "row-count manifest"

pg_dump --format=custom --no-owner --no-privileges | age -r "$AGE_RECIPIENT" > "$work/$name.dump.age" \
  || fail "pg_dump/age"
[ -s "$work/$name.dump.age" ] || fail "empty dump"

local_sum=$(sha256sum "$work/$name.dump.age" | cut -d' ' -f1)
dest="r2:${R2_BUCKET}/${BJJ_ENV}/daily"
rclone copyto "$work/$name.dump.age" "$dest/$name.dump.age" || fail "upload dump"
rclone copyto "$work/$name.manifest.json" "$dest/$name.manifest.json" || fail "upload manifest"

# Verify what is actually in R2, not what we think we sent.
remote_sum=$(rclone cat "$dest/$name.dump.age" | sha256sum | cut -d' ' -f1) || fail "download for verify"
[ "$local_sum" = "$remote_sum" ] || fail "checksum mismatch after upload ($local_sum vs $remote_sum)"

# First of the month: also keep a monthly copy (longer retention via its own lifecycle rule).
if [ "$(date -u +%d)" = "01" ]; then
  rclone copyto "$dest/$name.dump.age" "r2:${R2_BUCKET}/${BJJ_ENV}/monthly/$name.dump.age" || fail "monthly copy"
  rclone copyto "$dest/$name.manifest.json" "r2:${R2_BUCKET}/${BJJ_ENV}/monthly/$name.manifest.json" || fail "monthly manifest"
fi

echo "backup ok: $name sha256=$local_sum"
ok=1
ping ""
