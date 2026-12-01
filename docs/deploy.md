# Deployment guide

Day to day there is one command:

```bash
gh workflow run deploy.yml -f environment=production   # staging deploys by itself on push to main
```

Everything below is the **one-time setup**, in order. Steps marked ⚑ need Samuel (accounts,
credentials, DNS).

## 1. Server

The naŭ VPS (Hetzner, Ubuntu 24.04, Docker), shared with naŭ and several client systems — decision 0006. Load the `vps-ops` skill before touching it: most of what runs there is not this app. Each
environment lives in `~/apps/bjj-<env>/` as root, like every other service on the box.

The deploy authenticates with an ed25519 key made for this repository only, so it can be revoked
without touching naŭ's deploy key:

```bash
ssh-keygen -t ed25519 -N '' -C 'github-actions bjj-app' -f bjj-deploy
ssh nau 'cat >> ~/.ssh/authorized_keys' < bjj-deploy.pub
```

## 2. DNS ⚑

A records for `bjj.9nau.com` and `bjj-staging.9nau.com` → the VPS IPv4, **proxied** like the rest of
`9nau.com` (done 2026-11-27). Staging is `bjj-staging`, not `staging.bjj`: Cloudflare's free edge
certificate covers `*.9nau.com` only one level deep, so a second-level name fails TLS at the edge.
Behind the proxy the origin certificate comes from the gateway's `letsencrypt-dns` resolver, and the
API reads the client address from `CF-Connecting-IP` (`apps/api/src/common/client-ip.ts`).
(Load the `cloudflare-ops` skill for this step.)

## 3. Gateway network

The gateway (`nau-gateway`) belongs to the naŭ repo (`docker-compose.yml` at its root, shipped by
`ci-gateway.yml`). The app reaches it through its own network, `bjj-network`, the same way the
client sites use `violeta-network` and `karen-network`:

```bash
ssh nau 'docker network create bjj-network && docker network connect bjj-network nau-gateway'
```

`docker network connect` attaches the running gateway with no restart, but it does not survive the
gateway being recreated. The permanent half is in the naŭ repo — `bjj-network` in the gateway's
`networks:` list and as an `external` network — and must land there before the next gateway
deploy, or that deploy silently detaches this app. `remote-deploy.sh` refuses to deploy while the
gateway is not on the network, so a detached gateway shows up as a red deploy, not as a 404.

## 4. GitHub ⚑

Repository secrets (Settings → Secrets → Actions):

| Secret            | Value                                                     |
| ----------------- | --------------------------------------------------------- |
| `VPS_HOST`        | the naŭ VPS IPv4                                          |
| `VPS_USER`        | `root` (as every other deploy on the box)                 |
| `VPS_SSH_KEY`     | contents of `bjj-deploy` (§1); then delete the local copy |
| `VPS_KNOWN_HOSTS` | output of `ssh-keyscan -t ed25519 <VPS_HOST>`             |

Environments `staging` and `production` (Settings → Environments), each with secret `ENV_FILE`:
start from [`infra/env.server.example`](../infra/env.server.example), fill it, then

```bash
tr -d '\r' < staging.env > staging.lf.env      # LF only
gh secret set ENV_FILE --env staging --repo samuelaure/bjj-app < staging.lf.env
gh secret list --env staging --repo samuelaure/bjj-app   # check the fresh timestamp
```

Never `--body` (it stores the literal string; `--body -` once stored a single dash). Production
passwords must differ from staging and from the dev defaults; generate with `openssl rand -hex 32`.
Optionally require a reviewer on the `production` environment.

## 5. Backups ⚑

Steps 1–2 and 5 were done on 2026-12-01 (decision 0005 has the reasons).

1. R2 bucket `bjj-backups`, **jurisdiction EU**, Standard class. Lifecycle rules: `daily-30d`
   (`production/daily/`, delete after 30 days) and `monthly-365d` (`production/monthly/`, 365
   days). Bucket lock rule `production-28d` (`production/`, 28 days — never "Indefinite", the
   form's default). Add the same pair for `staging/` when staging gets a host.
2. Two account API tokens scoped to that bucket only: `bjj-backup-server-rw` (Object Read &
   Write, client IP = the VPS, TTL forever) → `BACKUP_R2_ACCESS_KEY_ID` /
   `BACKUP_R2_SECRET_ACCESS_KEY` in the `ENV_FILE`; `bjj-backup-restore-ro` (Object Read only, no
   IP filter) → `BACKUP_R2_READ_ACCESS_KEY_ID` / `_SECRET_ACCESS_KEY` on the `production`
   environment. Endpoint: the **`.eu.`** one,
   `https://<account-id>.eu.r2.cloudflarestorage.com` (the dashboard shows the plain one, which
   fails for EU buckets).
3. `age-keygen -o bjj-backup.key` on your own machine. Public key (`age1…`) →
   `BACKUP_AGE_RECIPIENT` in the `ENV_FILE`s. Whole key file → secret `BACKUP_AGE_IDENTITY` on the
   `production` environment. Keep an offline copy: without it no backup can be read.
4. healthchecks.io: three checks — staging backup, production backup (daily, 2 h grace), restore
   test (weekly, 1 day grace) — notifying by email and Telegram. Ping URLs →
   `BACKUP_HC_PING_URL` (per `ENV_FILE`) and `RESTORE_HC_PING_URL` (production environment secret).
5. Environment variables on `production`: `BACKUP_R2_BUCKET`, `BACKUP_R2_ENDPOINT` (the `.eu.`
   endpoint).
6. Switch them on, together: `COMPOSE_PROFILES=backup` in the production `ENV_FILE` (starts the
   backup container; the deploy then refuses any missing `BACKUP_*` variable) and the repository
   variable `BACKUPS_ENABLED=true` (runs the weekly restore test). Mandatory before the first real
   member is entered — the demo runs without them on fictitious data only.

## 6. First deploy

```bash
gh variable set DEPLOY_ENABLED --body true --repo samuelaure/bjj-app
gh workflow run deploy.yml -f environment=staging
```

Then create the platform admin (once per environment) and open the printed link:

```bash
ssh nau 'cd ~/apps/bjj-staging && docker compose exec api node dist/cli.js create-platform-admin --email <you> --name "<your name>"'
```

## 7. Prove the backups (Release 0 acceptance)

```bash
ssh nau 'cd ~/apps/bjj-production && docker compose exec backup backup.sh'
gh workflow run restore-test.yml
```

Both must pass, and healthchecks.io must show the pings, before Release 0 counts as done.

## Rollback

Every deploy is tagged `sha-<commit>`. On the server: set `IMAGE_TAG=sha-<previous>` in
`~/apps/bjj-<env>/.env`, then `docker compose up -d`. Migrations are written to be backward
compatible with the previous release, so the database does not need to roll back.

## Verifying a deploy

The workflow already checks health 5× inside and 3× outside and fails on any restart. By hand:

```bash
docker inspect bjj-production-api-1 --format 'Restarts:{{.RestartCount}}'
curl -s https://bjj.9nau.com/api/health
docker logs bjj-production-backup-1 --tail 20    # last nightly run
```
