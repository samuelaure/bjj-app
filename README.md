# BJJ gym management

[![CI](https://github.com/samuelaure/bjj-app/actions/workflows/ci.yml/badge.svg)](https://github.com/samuelaure/bjj-app/actions/workflows/ci.yml)
[![Weekly restore test](https://github.com/samuelaure/bjj-app/actions/workflows/restore-test.yml/badge.svg)](https://github.com/samuelaure/bjj-app/actions/workflows/restore-test.yml)

A multi-tenant web platform for Brazilian Jiu-Jitsu academies: members, class schedules,
attendance, fee tracking, belt promotions and notifications. Built for a gym in Benidorm (Spain)
that ran on a paper notebook, and multi-gym from the data model up so other academies can be
onboarded.

One installable PWA serves four roles — reception tablet, instructors, owner, and students (or the
parents of minors) — with permissions enforced on the server. Interface in Spanish, with all text in
translation files.

**Status:** in production with the gym's real members since December 2026. Every merge to `main`
passes CI; production deploys are a manual, one-click workflow.

## What it does

- **Members** — profiles, membership plans with commitment periods, pause / resume / change plan /
  leave, with every transition kept in the history; public sign-up requests the desk approves.
- **Schedule and attendance** — weekly timetable, class rosters, check-in by rotating QR code or by
  the desk, per-class instructor.
- **Payments** — cash and other methods, billing rules with grace periods, overdue detection,
  member-reported payments that staff confirm or reject.
- **Finance panel** — expected vs collected income, overdue amounts, late-payment rate, 3-month
  projection, income by plan and method, joins and leaves.
- **Member portal** — students see their plan, payments and attendance, accept the gym's terms and
  request plan changes; staff can "view as member" to support them.
- **Notifications** — transactional e-mail (access links, password reset, payment reminders,
  overdue notices) with per-type switches and a delivery log.
- **Platform** — a superadmin creates gyms and their first admin; append-only audit log.

## Stack

pnpm monorepo · **NestJS** API · **React 19 + Vite** PWA · **PostgreSQL 18 + Prisma** · **Zod**
schemas shared by both sides · Vitest · Docker + Traefik on a Hetzner VPS · GitHub Actions ·
encrypted backups to Cloudflare R2 · Resend for e-mail.

## Architecture

```mermaid
flowchart LR
  subgraph Client
    PWA["React PWA<br/>(reception tablet, staff, members)"]
  end
  subgraph VPS["Hetzner VPS (Docker)"]
    T["Traefik<br/>HTTPS"] --> API["NestJS API<br/>+ static PWA"]
    API -->|"RLS-restricted role"| DB[("PostgreSQL 18<br/>row-level security")]
    B["Backup job"] --> DB
  end
  PWA --> T
  B -->|"encrypted, checksummed"| R2[("Cloudflare R2")]
  R2 -->|"weekly restore test"| GH["GitHub Actions"]
  API --> M["Resend (e-mail)"]
```

```
apps/api         NestJS API (also serves the built PWA in production)
apps/web         React PWA
packages/shared  Zod schemas and types used by api and web
infra/           compose files, Postgres role bootstrap, backup and deploy scripts
docs/            deploy guide, e-mail setup, decision log (docs/decisiones/)
scripts/         Playwright screenshot harness (every screen × role × phone/desktop)
```

## Decisions worth knowing

**Gym isolation is enforced by Postgres, not only by the API.** Every gym-scoped table has
row-level security forced on, and the API connects as a role that cannot bypass it — it refuses to
boot otherwise. A test fails if any future table with a `gym_id` column ships without a policy.
Details in [docs/decisiones/0003](docs/decisiones/0003-aislamiento-rls.md).

**Sessions are opaque and revocable.** httpOnly cookie sessions stored hashed, argon2id passwords,
per-account lockout (the whole gym shares one public IP, so IP throttling alone fails), and
constant-time login for unknown e-mails ([0004](docs/decisiones/0004-autenticacion.md)).

**Backups are proven, not assumed.** Nightly encrypted dumps are verified by checksum after upload,
and a weekly job restores the latest one on a separate machine and compares it row by row with what
was backed up. The decryption key never sits on the server
([0005](docs/decisiones/0005-copias-de-seguridad.md)).

**One container per environment.** The API serves the PWA, so staging and production are one image
each, with memory caps on a shared server ([0002](docs/decisiones/0002-un-contenedor.md),
[0006](docs/decisiones/0006-despliegue.md)).

All decisions: [docs/decisiones/](docs/decisiones/).

## Quality

- **CI on every pull request** runs lint, Prettier, type-check, the API test suite (~95 tests)
  against a real Postgres 18 with the same two-role RLS setup as production, and the web build.
- Isolation is tested at three levels: schema (policies exist), database (queries as the app role)
  and HTTP (cross-gym requests are refused).
- Migrations are dry-run on production inside a rolled-back transaction, after a fresh backup,
  before each deploy.

## Running it locally

Requires Node 22, pnpm 10 and Docker.

```bash
pnpm install
docker compose -f infra/compose.dev.yml up -d        # Postgres 18 on 127.0.0.1:5442
cp apps/api/.env.example apps/api/.env
pnpm --filter @bjj/shared build
pnpm --filter @bjj/api db:deploy                     # apply migrations
pnpm --filter @bjj/api build
pnpm --filter @bjj/api cli create-platform-admin --email you@example.test --name "You"
pnpm dev                                             # api :3000, web :5173 (proxies /api)
```

Open the printed link to set a password, sign in at http://localhost:5173, and create a gym from
**Plataforma**.

Checks (the same ones CI runs):

```bash
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test
```

Screenshots of every screen per role, at 390 px and 1280 px: see the header of
[`scripts/screenshots.mjs`](scripts/screenshots.mjs).

Deployment: [docs/deploy.md](docs/deploy.md) · E-mail: [docs/email.md](docs/email.md).

## License

© Samuel Aure. All rights reserved. The source is public for reference.
