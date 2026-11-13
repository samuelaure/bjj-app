# Changelog

## Unreleased — Release 0: foundation

- Monorepo (pnpm): NestJS API, React PWA, shared Zod schemas. CI runs lint, format, typecheck and
  the test suite against a real Postgres 18.
- Multi-gym isolation: Postgres row-level security on every gym-scoped table, an API role that
  cannot bypass it, and tests at the schema, database and HTTP levels.
- Staff authentication: cookie sessions, argon2id, per-account lockout, one-time set-password
  links. Roles: admin, reception, instructor (member arrives with Release 1).
- Platform: superadmin creates gyms and their first admin; gym admins manage their staff.
- Audit log (append-only) for gym and role changes.
- Installable PWA shell in Spanish with all text in translation files; install hint for iOS.
- Infrastructure: Docker image serving API + PWA, Traefik with automatic HTTPS, staging and
  production environments, nightly encrypted backups to R2 with checksum verification, weekly
  off-server restore test.
