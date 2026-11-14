# Release 0 plan: stack, structure and data model

Status: **approved 2026-11-27; implemented** except the steps that need the real VPS (§6). Where
the build changed the plan, the text below says so; the reasoning is in `docs/decisiones/`.

Decisions already agreed (2026-11-27): Vite + React PWA, NestJS API, Postgres + Prisma, BullMQ
(when the first job queue is needed), English in code and Spanish only in translation files, a
dedicated VPS, temporary domain `bjj.9nau.com`, private repo `bjj-app`, backdated commits.

---

## 1. Libraries

All licenses are permissive. The license is listed next to each library and checked again when it is installed.

| Area             | Choice                                                                | Why                                                                                                                                     |
| ---------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo         | pnpm workspaces (MIT)                                                 | Same as `nau` and `conversation-os`. No Turborepo: three packages don't need it                                                         |
| API              | NestJS 11 (MIT)                                                       | Portfolio standard. Guards and interceptors are where tenancy and role checks live                                                      |
| ORM              | Prisma 7 + `@prisma/adapter-pg` (Apache-2.0)                          | Portfolio standard (Prisma 5 elsewhere; 7 here, pinned — decision 0001). RLS in §3                                                      |
| Database         | PostgreSQL 18 (PostgreSQL License)                                    | Native `uuidv7()`. Sortable IDs that are also safe to generate on the device, for offline check-in                                      |
| Validation       | Zod 4 (MIT)                                                           | One schema in `packages/shared` validates both the API input and the web forms. A small custom Nest pipe, so no `nestjs-zod` dependency |
| Password hashing | `@node-rs/argon2` (MIT)                                               | argon2id, prebuilt binaries, no node-gyp on Windows                                                                                     |
| Rate limiting    | `@nestjs/throttler` (MIT) + per-account lockout in the DB             | Throttling by IP alone fails behind the gym's shared NAT, so failed attempts are also counted per account                               |
| Auth             | Opaque session token in an httpOnly cookie, stored hashed in Postgres | Can be revoked instantly. Web and API share one origin (`/api` routed by Traefik), so **no CORS at all**                                |
| Web              | React 19 + Vite + `vite-plugin-pwa`/Workbox (MIT)                     | Vite is a better fit than Next for an authenticated SPA with offline support                                                            |
| Routing / data   | React Router (MIT), TanStack Query (MIT)                              | Boring, well maintained                                                                                                                 |
| UI               | Tailwind 4 (MIT) + Radix primitives (MIT)                             | Accessible primitives; our own components on top                                                                                        |
| i18n             | i18next + react-i18next (MIT)                                         | `es` now. A lint rule rejects text strings written directly in JSX                                                                      |
| Tests            | Vitest (MIT) across the repo, Playwright (Apache-2.0) for end-to-end  | One runner for API and web. Playwright is already used in `nau`                                                                         |
| Lint             | ESLint + typescript-eslint, Prettier (MIT)                            | —                                                                                                                                       |
| Gateway          | Traefik (MIT)                                                         | Same as the existing VPS, so `vps-ops` knowledge carries over                                                                           |
| Backups          | `pg_dump` → `age` encryption (BSD-3) → Cloudflare R2                  | R2 is already in use. Details in §5                                                                                                     |

Libraries for later releases are picked when those releases start: `qr-scanner` and `qrcode` in
Release 1, `idb` in Release 2, BullMQ + Redis (with `requirepass`) in Release 3. Redis is
deliberately left out of Release 0 because nothing needs it yet.

## 2. Project structure

```
bjj-app/
├── apps/
│   ├── api/            NestJS: src/modules/<feature>, prisma/ (schema + migrations)
│   └── web/            Vite React PWA: src/features/<feature>, src/i18n/es/*.json
├── packages/
│   └── shared/         Zod schemas, DTO types, role/permission constants, shared by api and web
├── infra/
│   ├── compose.prod.yml, compose.staging.yml, compose.dev.yml
│   └── backup/         dump, encrypt, upload and restore-test scripts
├── docs/
│   ├── decisiones/     one short page per technical decision
│   ├── deploy.md
│   └── CHANGELOG.md
└── .github/workflows/  ci.yml (lint, typecheck, tests with a real Postgres), deploy.yml
```

## 3. Multi-gym isolation: how it works

Three layers. Each one catches what the layer before it misses:

1. **API:** every authenticated request carries the `gym_id` from the session (never from the URL
   or the body). An interceptor opens a transaction and runs
   `set_config('app.gym_id', <id>, true)`. The transaction client is stored in Node's built-in
   `AsyncLocalStorage`, so every query in that request runs inside the transaction.
2. **Postgres RLS:** every table with a `gym_id` has `ENABLE` + `FORCE ROW LEVEL SECURITY` and the
   policy `gym_id = current_setting('app.gym_id')::uuid`. The API connects as `bjj_app`, which does
   not own the tables and has no `BYPASSRLS`. Migrations run as `bjj_owner`. Platform
   superadmin actions use a separate connection, used only by the `platform` module.
3. **Composite foreign keys:** child tables reference `(gym_id, id)` rather than just `id`, so a row
   in gym A _cannot_ point at a member of gym B, even if a bug occurs.

Isolation tests in CI:

- **Seeded:** two gyms. For every endpoint and role, use a session from gym A to request gym B's IDs. The response must be 404.
- **Database level:** with `app.gym_id = A`, every RLS table returns only gym A's rows. With no gym set, it returns nothing.
- **Schema guard:** list every table that has a `gym_id` column and fail unless RLS is enabled,
  forced and has a policy. This catches the future table that forgets it, which is the realistic
  way isolation breaks.

## 4. Data model

Rules carried over from the brief: soft delete only, derived values computed (in views), money stored as integer cents,
dates computed in the gym's timezone. `id` is `uuid` (v7) everywhere. Every gym-scoped table
has `gym_id`, `created_at` and `updated_at`.

### Created in Release 0

| Table           | Key columns                                                                                                                            | Notes                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `gym`           | slug, name, contact_email, phone, address, timezone (`Europe/Madrid`), locale (`es`), fee_due_day, dropout_threshold_pct, status       | Platform-level, no RLS. Settings are typed columns, not a jsonb blob                  |
| `user_account`  | email (citext, unique), password_hash (nullable, for students with passwordless login later), is_platform_admin, status, last_login_at | Global login identity. One person can belong to more than one gym                     |
| `gym_role`      | gym_id, user_id, role (`admin`, `reception`, `instructor`, `member`)                                                                   | One row per role. A user can hold several roles (the owner can also be an instructor) |
| `auth_session`  | user_id, gym_id, token_hash, expires_at, revoked_at, user_agent                                                                        | The gym is chosen at login; switching gym creates a new session                       |
| `login_attempt` | email, ip, succeeded, at                                                                                                               | Used for per-account lockout                                                          |
| `audit_log`     | gym_id, actor_user_id, entity, entity_id, action, before, after (jsonb), at                                                            | Append-only: `bjj_app` has no UPDATE or DELETE on it                                  |

### Planned for later releases (proposed now so the shape holds up)

**Release 1: people, schedule, attendance**

- `person`: gym_id, first_name, last_name, birth_date, email, phone, joined_on, member_status
  (`active` / `paused` / `left`, **nullable**), status_changed_at, notes, member_code (unique per
  gym), qr_token (random, can be rotated), user_id (nullable), import_batch_id (nullable). Whether
  someone is a minor is computed from birth_date, not stored.
- `guardianship`: gym_id, minor_person_id, guardian_person_id, relationship.
- `consent`: gym_id, subject_person_id, granted_by_person_id, purpose (`data_processing`,
  `image_rights`, `communications`), text_version, granted_at, revoked_at. This is the GDPR consent record, including consent from a guardian for a minor.
- `import_batch`: gym_id, filename, status, row_count, report (jsonb), created_by. A bad CSV import
  can be undone as a whole batch.
- `class_template`: gym_id, name, kind (`class` / `open_mat` / `kids` / `seminar`), weekday,
  start_time, duration_min, instructor_person_id, capacity, valid_from, valid_to. **A schedule change
  closes the current template and opens a new one**, so the session history stays accurate.
- `session`: gym_id, class_template_id (nullable for one-off seminars), starts_at, ends_at,
  instructor_person_id, capacity, status (`scheduled` / `cancelled`). Unique on (template, date). Sessions are created
  when first needed, not generated far ahead in bulk.
- `attendance`: id **generated on the device**, gym_id, session_id, person_id, checked_in_at,
  method (`search` / `code` / `qr` / `self`), recorded_by_user_id, device_id, voided_at,
  void_reason. Partial unique index on (session_id, person_id) for rows that are not voided. Together with the
  device-generated id, this makes offline sync in Release 2 idempotent without a migration.

**Release 2: fees**

- `fee_plan`: gym_id, name, amount_cents, period, active.
- `plan_assignment`: gym_id, person_id, fee_plan_id, starts_on, ends_on, amount_override_cents.
- `fee`: gym_id, person_id, plan_assignment_id, period_start, period_end, amount_cents, due_on.
  Unique on (person, period_start).
- `payment`: gym_id, fee_id, paid_on, amount_cents, method (`cash`), recorded_by_user_id, voided_at,
  voided_by, void_reason.
- View `fee_status`: `paid` / `pending` / `overdue`, computed from the payments that are not voided and the gym's local date.

**Release 3:** `login_token` (hashed, single use, expires), `telegram_link`, `notification_preference`,
`notification` + `notification_delivery` (status, attempts, last_error), `notification_template`.

**Release 4:** `belt` (a platform-level reference table with an `adult` / `kids` system and a sort order, because
kids belts follow their own system), `rank_promotion` (person, belt, stripes 0–4, promoted_on,
promoted_by, notes, voided). Views: current rank, and classes attended since the last promotion.
`dropout_alert` (with at most one open alert per person, which enforces "one alert per drop").

**Release 5:** `booking` (status, waitlist_position; the session row is locked while booking, which
handles two people taking the last spot at once), `lead`.

**Release 6:** `instructor_rating`, `suggestion`. Author is nullable. **Warning:** leaving the author
column empty isn't enough on its own to make a rating anonymous. The other risks need a design
decision in Release 6:

- `created_at` can be matched against the day's check-ins;
- request logs record who called the endpoint;
- stopping duplicate anonymous ratings would require storing something that links back to the author.

**Release 7:** `product`, `sale`, `technique`, `curriculum_item`, `person_technique`.

## 5. Infrastructure

- **VPS:** a new Hetzner CX22 (about €5/month) in an EU region (Falkenstein or Nuremberg), separate from the
  naŭ server. Docker Compose with Traefik and Let's Encrypt.
  _Changed in the build:_ runs on the naŭ VPS behind its existing Traefik gateway, on its own
  `bjj-network` (decision 0006).
- **Environments:** `bjj.9nau.com` (production) and `staging.bjj.9nau.com`. They run as separate compose
  projects with separate databases and credentials. Staging only ever holds fictitious seed data.
- **Deploy:** CI builds the images and pushes them to GHCR. Staging deploys on every push to
  `main`; production with the single documented command
  `gh workflow run deploy.yml -f environment=production`. The deploy runs `prisma migrate deploy` as
  a one-shot container _before_ the API starts, then checks health several times. Config is one
  secret per GitHub Environment (`ENV_FILE`), set only with `gh secret set NAME < file`.
  _Changed in the build:_ the API container also serves the PWA (decision 0002).
- **Backups:**
  - Every night: `pg_dump`, encrypted with `age` (the private key is kept off the server), uploaded to R2 with 30
    daily and 12 monthly copies kept.
  - **Every week, an automatic restore test:** the latest dump is restored into a throwaway
    Postgres and row counts are compared with a manifest written at backup time. _Changed in the
    build:_ it runs in GitHub Actions, not on the server — it needs the private key, which this
    plan keeps off the server (decision 0005).
  - healthchecks.io receives a ping on success and on failure, and alerts (email/Telegram) on a
    failure **or a missing run**. _Changed in the build:_ the scripts send no Telegram message
    themselves; healthchecks.io does it, so no bot token sits on the server.
- **Postgres and Redis** are never published to the host. Only ports 80 and 443 are open.

## 6. Release 0 acceptance (from the brief)

- [x] Staff can log in (and the platform superadmin can create a gym and its admin) — tests, plus
      manual run of the production image in Chrome.
- [ ] The app installs from the browser on Android and iOS — manifest, icons and service worker
      verified in Chrome; installing needs HTTPS on a real phone, so it waits for the VPS.
- [x] Deploy is one documented command — written and its pieces tested locally; first real run
      waits for the VPS.
- [x] The gym-isolation tests pass (locally; CI runs them once the repo is on GitHub).
- [ ] A backup restore verified by hand and by the weekly job — the full cycle passed locally with
      the real scripts; must be repeated on the VPS + R2 (`docs/deploy.md` §7).

## 7. Answered questions

1. Commits backdated from 2026-11-11.
2. VPS on Hetzner — setup steps in `docs/deploy.md`; access still to be provided.
3. healthchecks.io accepted.
4. Guardians are `person` rows with an empty `member_status` (Release 1).
