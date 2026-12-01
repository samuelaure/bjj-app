#!/bin/sh
# Runs ON the VPS, inside ~/apps/bjj-<env>/, invoked over SSH by .github/workflows/deploy.yml.
# The GHCR token arrives on stdin (never as an argument: arguments show up in `ps`).
#
# `set -eu` is not optional: on the naŭ VPS a deploy step failed on every run for months while
# the script carried on and reported success. Any failing step here stops the deploy.
set -eu

cd "$(dirname "$0")"
ghcr_user="${1:?usage: remote-deploy.sh <ghcr-user> < token}"

# The gateway is naŭ's (shared server, decision 0006) and joins bjj-network from the naŭ repo's
# compose. If a gateway redeploy ever drops it, the app would still start healthy and serve 404s
# from outside; fail here instead, with the cause named.
# One name per line + exact-line match: `grep -w` counts `-` as a word boundary, so it accepted a
# container named nau-gateway-old (tested).
docker network inspect bjj-network --format '{{range .Containers}}{{println .Name}}{{end}}' \
  | grep -qx nau-gateway \
  || { echo "nau-gateway is not attached to bjj-network (docs/deploy.md §3)" >&2; exit 1; }

docker login ghcr.io -u "$ghcr_user" --password-stdin >/dev/null
# Pulls the services of the active profiles only: no backup image while backups are off.
docker compose pull
docker compose --profile tools pull migrate

# Migrations before the new api starts. Migrations are written to be backward compatible with
# the api version still running (expand, then contract in a later release).
docker compose --profile tools run --rm migrate

docker compose up -d --remove-orphans
docker logout ghcr.io >/dev/null

# Health from inside the box, several times: one 200 can catch a container mid-restart-loop.
for i in 1 2 3 4 5; do
  sleep 4
  docker compose exec -T api wget -qO- http://127.0.0.1:3000/api/health >/dev/null \
    || { echo "health check $i failed" >&2; docker compose logs --tail 50 api >&2; exit 1; }
done
restarts=$(docker inspect "$(docker compose ps -q api)" --format '{{.RestartCount}}')
[ "$restarts" = "0" ] || { echo "api restarted $restarts times since deploy" >&2; exit 1; }

docker image prune -f >/dev/null
echo "deployed $(grep '^IMAGE_TAG=' .env)"
