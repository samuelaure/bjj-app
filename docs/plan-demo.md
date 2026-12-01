# Demo plan (approved 2026-12-01)

A working, demonstrable version for the first gym, ahead of the full Release 1 and 2 scope in
`plan-release-0.md`. Order is priority order; if time runs short, the **smallest demo** is items
1–3 reduced as marked, plus 4–7.

| #   | Item                                                                                          | Smallest demo                           | Status                                 |
| --- | --------------------------------------------------------------------------------------------- | --------------------------------------- | -------------------------------------- |
| 1   | Members: create, edit, list, search (name, contact, belt, plan, adult/kid, guardian for kids) | same                                    | ✅ 2026-12-01                          |
| 2   | Attendance: mark per class with one tap on a phone                                            | "today's classes" only, fixed timetable | ✅ 2026-12-01                          |
| 3   | Payments: record per member, see who is paid / pending this month (no payment gateway)        | "mark paid this month"                  | ✅ 2026-12-01                          |
| 4   | Admin login                                                                                   | already done in Release 0               | ✅                                     |
| 5   | Installable PWA on Android and iPhone                                                         | verify on real devices after deploy     | ⏳ served; real-device install pending |
| 6   | Deployed on the VPS with HTTPS at `bjj.samuelaure.com`                                        | same                                    | ✅ 2026-12-01                          |
| 7   | Fictitious sample data: ~15 members, adults and kids                                          | same                                    | ✅ 2026-12-01 (`seed-demo`)            |

Nothing had to be dropped: the full list shipped, per-member history excepted (it was never in
the minimum). Verified 2026-12-01: 53 API tests (members, attendance, payments, cross-gym
isolation); every screen exercised at 390 px width in Chrome; production health, Let's Encrypt
certificate, manifest and service worker checked from outside.

First to drop if short of time: per-member payment and attendance history, editing the timetable in
the app, the Android install prompt.

## Decisions for the demo (Samuel, 2026-12-01)

- **Domain** `bjj.samuelaure.com` (DNS at Hostinger, A record → the VPS, not proxied). Not
  `9nau.com`: it expired ([nau#170](https://github.com/samuelaure/nau/issues/170)).
- **No backup container for the demo**: fictitious data only. Working backups with a verified
  restore are a hard requirement before the first real member is entered.
- **Plans** (fictitious, editable later): Adults 55 €/month, Kids 40 €/month, 2 days/week 40 €/month.
- **Payment rule:** "paid" = a non-voided payment covers the current month (gym time zone);
  otherwise "pending". No surcharges or grace days yet.
- **Belts:** adults white, blue, purple, brown, black; kids white, grey, yellow, orange, green
  (no white/black-band variants); 0–4 stripes.
- **Timetable** (real):
  - Kids 5-9: Mon, Fri 17:30–18:30
  - Kids 10-13: Tue, Thu 17:30–18:30
  - Kids competition: Wed 17:30–18:30
  - Adults (Gi / No-Gi): Mon–Fri 19:30–20:30
  - Beginners: Mon, Wed, Fri 08:00–09:30
  - Cardio BJJ: Tue 08:30–09:30
  - Open Mat: Tue, Thu 11:00–13:00
- **Who marks attendance:** admin, reception, instructor. Members do not log in yet.
- **Kids' health data:** none for now (brief §12, to be designed). Guardian: name, phone, email.
- **Commits:** real time, nothing backdated.
