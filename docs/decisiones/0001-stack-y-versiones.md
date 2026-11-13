# 0001 — Stack and pinned versions

**Date:** 2026-11-27 · **Status:** accepted

pnpm monorepo: NestJS 12 API, React 19 + Vite 8 PWA, Postgres 18 + Prisma 7, Zod 4 shared between
both. Chosen to match the rest of Samuel's portfolio (NestJS, Postgres + Prisma, Tailwind), except
the client: **Vite, not Next** — an authenticated SPA with offline check-in (Release 2) gains
nothing from server rendering, and service workers are simpler without it.

Pins that are deliberately not "latest":

- **TypeScript `~6.0`, not 7.** typescript-eslint 8.74 declares `typescript <6.1.0`. Revisit when
  typescript-eslint supports 7.
- **Prisma `7.10.1`, not the `latest` tag.** On 2026-11-27 npm's `latest` for `prisma` pointed at
  `8.0.0-rc.36` while `@prisma/client` was at 7.10.1. Release candidates do not go to production.
- **NestJS 12 is ESM-only**, so the whole repo is `"type": "module"` with NodeNext resolution.
  Vitest needs `unplugin-swc` to emit decorator metadata for Nest's DI.
- **Postgres 18** for native `uuidv7()`: time-ordered ids that the device can also generate,
  which offline check-in relies on.

All dependencies are MIT, ISC, BSD or Apache-2.0 (checked with `npm view <pkg> license` at install).
