# 0004 — Staff authentication

**Date:** 2026-11-27 · **Status:** accepted (students get passwordless login in Release 3)

- **Opaque session in an httpOnly cookie**, stored as SHA-256 in `auth_session`. Chosen over JWT
  because it can be revoked instantly (logout, password reset, role removal, suspended gym) and the
  app is same-origin. 30-day sessions extended on use (reception tablets stay logged in).
- **SameSite=Lax + Origin check** for CSRF. Strict would drop the cookie when the installed PWA is
  opened from a link (Telegram notifications in Release 3).
- **argon2id** for passwords (12–128 chars). Login runs a dummy verify for unknown emails so timing
  does not reveal which accounts exist.
- **Lockout per account** (5 failures in 15 min) plus a loose per-IP throttle. IP-only throttling
  fails here: the whole gym shares one public IP.
- **One-time set-password links instead of email.** No transactional email provider exists in the
  portfolio yet (checked `nau`, `conversation-os`); it is chosen in Release 3. Until then the admin
  who creates a staff member gets the link on screen (72 h, single use, only the hash stored).
- **Platform superadmin** is a flag on the account, created only by the CLI
  (`node dist/cli.js create-platform-admin`). No API route can grant it.
