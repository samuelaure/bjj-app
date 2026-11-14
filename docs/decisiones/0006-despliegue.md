# 0006 — Deployment

**Date:** 2026-11-27 · **Status:** accepted

- **Runs on the naŭ VPS**, behind its existing gateway (`nau-gateway`, Traefik v3). Changed
  2026-11-27 by Samuel from the original plan of a dedicated VPS: one box to operate instead of
  two. Accepted trade-off: root on that server (or a container escape from any of its ~25
  containers) reaches this app's data, minors' included; a dedicated VPS would not share that
  blast radius. Moving later is cheap — two compose projects, a DNS change and a restored backup.
- Isolation on the shared box: the api is the only container on `bjj-network`, which the gateway
  joins (as with the client sites' networks); Postgres is on an `internal` network with no host
  port; every container has a memory cap.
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
- **Behind Cloudflare's proxy**, like the rest of `9nau.com`: origin certificates come from the
  gateway's DNS-challenge resolver, staging is `bjj-staging.9nau.com` (the free edge certificate
  covers one level only), and the API takes the client address from `CF-Connecting-IP` only when
  the hop is a Cloudflare address — measured on the gateway that `X-Forwarded-For` only ever holds
  the edge (`common/client-ip.ts`).
