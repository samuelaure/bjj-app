# 0005 — Backups and the restore test

**Date:** 2026-11-27 · **Status:** accepted

Nightly at 03:00 Europe/Madrid the `backup` container dumps Postgres, encrypts with `age` to a
public key, uploads to R2, **re-downloads and compares SHA-256**, and only then pings
healthchecks.io. Any failure pings `/fail`; a run that never happens is caught by healthchecks.io's
missed-ping alert. Alerts go by email/Telegram from healthchecks.io — the scripts hold no bot token.

Choices, and why:

- **The private key is not on the server.** A compromised VPS must not be able to read its own
  backups. Consequence: the restore test cannot run on the server. It runs weekly in GitHub Actions
  (`restore-test.yml`) with the key as a secret, restoring into a throwaway Postgres.
- **Restore test compares row counts** with a manifest written at backup time, and fails if the
  newest backup is older than 36 h (catches a backup job that silently stopped).
- **The server never deletes backups.** Retention is an R2 lifecycle rule (daily 30 d, monthly
  365 d), so credentials stolen from the server cannot erase history.
- `busybox ash` has no `ERR` trap; failure reporting is an `EXIT` trap with a success flag, so a
  step that fails without an explicit handler still pings `/fail`.

Verified locally on 2026-11-27 with the real scripts (local directory standing in for R2): success
pings start→ok; a wrong DB password pings start→fail and exits 1; restore of the real dump matched
the manifest; a tampered manifest made the restore test fail and print the differing counts.
Still to verify once on the real VPS + R2 (Release 0 acceptance).
