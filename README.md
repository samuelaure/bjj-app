# BJJ gym management

A web platform for Brazilian Jiu-Jitsu academies: members, class schedules, attendance, cash fee
tracking, belt promotions and notifications. Built for a gym in Benidorm (Spain) that runs on a
paper notebook today, and multi-gym from the data model up so other academies can be onboarded
later.

One installable PWA serves four roles — reception tablet, instructors, owner, and students (or the
parents of minors) — with permissions enforced on the server. Interface in Spanish, with all text
in translation files.

> **Status: Release 0 (foundation).** Staff login, roles, gym isolation, the installable shell,
> audit log, backups and deployment. Members, classes and attendance arrive in Release 1.
> See [CHANGELOG.md](CHANGELOG.md).

## Stack

pnpm monorepo · NestJS 12 API · React 19 + Vite PWA · PostgreSQL 18 + Prisma 7 · Zod schemas
shared by both sides · Docker + Traefik on a Hetzner VPS · encrypted backups to Cloudflare R2.

```
apps/api         NestJS API (also serves the built PWA in production)
apps/web         React PWA
packages/shared  Zod schemas and types used by api and web
infra/           compose files, Postgres role bootstrap, backup and deploy scripts
docs/            deploy guide, decision log (docs/decisiones/)
```

## Running it locally

Requires Node 22, pnpm 10 and Docker.

```bash
pnpm install
docker compose -f infra/compose.dev.yml up -d        # Postgres 18 on 127.0.0.1:5434
cp apps/api/.env.example apps/api/.env
pnpm --filter @bjj/shared build
pnpm --filter @bjj/api db:deploy                     # apply migrations
pnpm --filter @bjj/api build
pnpm --filter @bjj/api cli create-platform-admin --email you@example.test --name "You"
pnpm dev                                             # api :3000, web :5173 (proxies /api)
```

Open the printed link to set a password, sign in at http://localhost:5173, and create a gym
from **Plataforma**.

Checks (the same ones CI runs, against a real Postgres):

```bash
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test
```

## Decisions worth knowing

**Gym isolation is enforced by Postgres, not only by the API.** Every gym-scoped table has
row-level security forced on, and the API connects as a role that cannot bypass it — it refuses
to boot otherwise. A test fails if any future table with a `gym_id` column ships without a
policy. Details in [docs/decisiones/0003](docs/decisiones/0003-aislamiento-rls.md).

**Backups are proven, not assumed.** Nightly encrypted dumps are verified by checksum after
upload, and a weekly job restores the latest one on a separate machine and compares it row by
row with what was backed up. The decryption key never sits on the server
([0005](docs/decisiones/0005-copias-de-seguridad.md)).

Deployment: [docs/deploy.md](docs/deploy.md).
