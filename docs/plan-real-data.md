# Plan — real data from 2026-12-01 (evening)

Decided by Samuel on 2026-12-01: real members are loaded tonight. Deploy at 22:00 whatever is
finished and green; the rest stays on `feat/real-data`.

0. ✅ Backups on without healthchecks.io (ping optional), manual backup reaches R2, restore test.
1. ✅ Demo marking: `person.is_demo` and `gym_role.is_demo`, backfilled for the seeded demo gym.
   Admin action "delete test data": confirmation, archive copy (`demo_purge_archive`, jsonb) and
   delete in one SECURITY DEFINER function — `bjj_app` keeps no DELETE on business tables.
   Plans, payment methods and the timetable are configuration, not demo data: they stay.
2. ✅ Members: archive / restore; member page with payment history.
3. ✅ Plans CRUD (name, price, period 1/3/6/12 months); payment methods CRUD (admin).
4. ✅ Per-member billing day; status paid / pending (due within 7 days) / overdue; a payment covers
   the plan's period from the first unpaid month.
5. ✅ Member portal: account linked to a person (or a guardian to their kids); plan, next due date,
   history; report a payment with a receipt (image/PDF, stored in Postgres so backups cover it);
   desk approves or rejects.
6. ✅ (P2) weekly timetable, "I'll come" notice, QR check-in (rotating code, 3-min validity), instructor view with QR / notice badges.
