# 0006 — Deployment

**Date:** 2026-11-27 · **Status:** accepted

- Dedicated Hetzner VPS (separate from the naŭ server): a commercial multi-gym product holding
  minors' data should not share a blast radius with unrelated systems.
- **Staging deploys on every push to `main`; production only by hand**
  (`gh workflow run deploy.yml -f environment=production`), optionally gated by approval on the
  GitHub Environment. Deploys stay off until `DEPLOY_ENABLED=true` is set (no permanently-red check
  before the VPS exists).
- Images go to GHCR tagged `sha-<commit>`; rollback = pin `IMAGE_TAG` in the server `.env` and
  `docker compose up -d`.
- One whole-file secret per environment (`ENV_FILE` on each GitHub Environment), written to
  `~/apps/bjj-<env>/.env` by the deploy, which refuses a file missing required keys or meant for
  another environment.
- `remote-deploy.sh` is `set -eu` and checks health five times from inside plus three times from
  outside, and fails on any container restart — a single 200 can hit a container mid-restart-loop.
- **Traefik labels use compose list syntax.** In mapping syntax compose does not interpolate keys,
  so `routers.bjj-${BJJ_ENV}` reached Traefik literally and both environments would have shared a
  router. The port is explicit because Traefik v3 reported "port is missing" despite `EXPOSE`.
  Both verified with a local Traefik routing two environments by Host header.
