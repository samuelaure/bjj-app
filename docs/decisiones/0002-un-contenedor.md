# 0002 — The API serves the PWA (one container)

**Date:** 2026-11-27 · **Status:** accepted

The production image contains the built web app and the API serves it (`WEB_DIST`,
`app.factory.ts`). Alternative considered: a separate static container (nginx) with Traefik
routing `/api` to the API.

Why one container: web and API are always deployed together from the same commit, so separating
them buys nothing; same origin comes for free (no CORS, the session cookie and the Origin CSRF
check need no configuration); one container fewer on a small VPS.

Caching is the part that matters: hashed `/assets/*` are `immutable` for a year; `index.html`,
`sw.js` and the manifest are `no-cache`, otherwise installed phones keep an old version
indefinitely. Security headers (CSP without inline scripts, HSTS, frame-ancestors) are set by the
API — no helmet dependency for five headers.
