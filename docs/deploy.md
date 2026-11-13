# Deployment guide

Day to day there is one command:

```bash
gh workflow run deploy.yml -f environment=production   # staging deploys by itself on push to main
```

Everything below is the **one-time setup**, in order. Steps marked ⚑ need Samuel (accounts,
credentials, DNS).

## 1. VPS ⚑

Hetzner CX22, Ubuntu 24.04, EU region (Falkenstein or Nuremberg). Separate from the naŭ server
(decision 0006). Hetzner Cloud firewall: allow inbound 22, 80, 443 only.

```bash
# as root, once
apt-get update && apt-get -y upgrade
curl -fsSL https://get.docker.com | sh          # Docker Engine + compose plugin
adduser --disabled-password --gecos '' deploy && usermod -aG docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
# put the deploy public key (step 4) in /home/deploy/.ssh/authorized_keys, mode 600
```

Disable SSH password login (`PasswordAuthentication no`) before anything else is exposed.

## 2. DNS ⚑

A records for `bjj.9nau.com` and `staging.bjj.9nau.com` → VPS IPv4, **DNS only (grey cloud)**: the
TLS-ALPN certificate challenge cannot pass through Cloudflare's proxy. (Load the `cloudflare-ops`
skill for this step.)

## 3. Gateway

```bash
# as deploy
mkdir -p ~/apps/traefik && cd ~/apps/traefik
# copy infra/traefik/compose.yml here as docker-compose.yml
echo 'ACME_EMAIL=<address for Let'"'"'s Encrypt expiry notices>' > .env
docker compose up -d
```

## 4. GitHub ⚑

Repository secrets (Settings → Secrets → Actions):

| Secret            | Value                                                     |
| ----------------- | --------------------------------------------------------- |
| `VPS_HOST`        | VPS IP or hostname                                        |
| `VPS_USER`        | `deploy`                                                  |
| `VPS_SSH_KEY`     | private half of a new ed25519 key made for this repo only |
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

1. R2 bucket `bjj-backups` with lifecycle rules: prefix `production/daily/` and
   `staging/daily/` expire after 30 days; `*/monthly/` after 365 days.
2. Two R2 API tokens scoped to that bucket: **read+write** for the server (`BACKUP_R2_*` in each
   `ENV_FILE`) and **read-only** for the restore test (`BACKUP_R2_READ_ACCESS_KEY_ID` /
   `_SECRET_ACCESS_KEY` on the `production` environment).
3. `age-keygen -o bjj-backup.key` on your own machine. Public key (`age1…`) →
   `BACKUP_AGE_RECIPIENT` in the `ENV_FILE`s. Whole key file → secret `BACKUP_AGE_IDENTITY` on the
   `production` environment. Keep an offline copy: without it no backup can be read.
4. healthchecks.io: three checks — staging backup, production backup (daily, 2 h grace), restore
   test (weekly, 1 day grace) — notifying by email and Telegram. Ping URLs →
   `BACKUP_HC_PING_URL` (per `ENV_FILE`) and `RESTORE_HC_PING_URL` (production environment secret).
5. Environment variables on `production`: `BACKUP_R2_BUCKET`, `BACKUP_R2_ENDPOINT`.

## 6. First deploy

```bash
gh variable set DEPLOY_ENABLED --body true --repo samuelaure/bjj-app
gh workflow run deploy.yml -f environment=staging
```

Then create the platform admin (once per environment) and open the printed link:

```bash
ssh deploy@<VPS_HOST> 'cd ~/apps/bjj-staging && docker compose exec api node dist/cli.js create-platform-admin --email <you> --name "<your name>"'
```

## 7. Prove the backups (Release 0 acceptance)

```bash
ssh deploy@<VPS_HOST> 'cd ~/apps/bjj-production && docker compose exec backup backup.sh'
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
