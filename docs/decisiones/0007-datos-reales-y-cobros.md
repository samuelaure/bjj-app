# 0007 — Real data, billing and payment receipts

**Date:** 2026-12-01 · **Status:** accepted

Real members are loaded from 2026-12-01, into the same gym that held the demo.

- **Demo marking is on the person, not on every row.** `person.is_demo` (and `gym_role.is_demo` for
  the test logins) is enough: the purge removes a demo person _with_ their attendance, payments
  and reports. That way a real payment recorded on a demo member during a walkthrough is still
  cleaned up. Plans, payment methods and the timetable are configuration, not demo data, and stay.
- **The purge is one SECURITY DEFINER function** (`app_purge_demo_data`) that copies everything it
  will delete into `demo_purge_archive` (jsonb) in the same transaction. `bjj_app` keeps no DELETE
  on business tables; granting it would open every row. The archive is in the nightly backup.
- **Billing per member.** Each member has a `billing_day` (1–28); a payment covers the plan's
  `period_months` from the first unpaid month, and the _server_ picks that period, so two people at
  the desk cannot book different months. Status: overdue the day after the due date (no grace),
  pending within 7 days of it, paid otherwise. Grace days and the window are fee rules (brief §12)
  still to confirm with the gym.
- **Receipts live in Postgres (`bytea`, ≤ 5 MB), not in R2 or on a volume.** Files are small and
  few; one store means the encrypted nightly backup and the weekly restore test already cover them,
  with no second credential, bucket or retention rule to get wrong. The type is sniffed from the
  first bytes (JPEG, PNG, WebP, HEIC, PDF), never taken from the client, and served with
  `nosniff` and a sandboxing CSP. Revisit if receipts grow past a few hundred MB.
- **healthchecks.io pings are optional** until the URLs exist: a backup that runs unmonitored beats
  none. Until then a failure only reaches the container log, and a failed restore test only the
  GitHub e-mail.
