# E-mail (Resend) — built, off until configured

The app sends mail only when **both** `RESEND_API_KEY` and `MAIL_FROM` are set and the sending
domain is verified in Resend. Without them everything works as before: access and reset links are
still generated for the desk to copy, and Settings → Notifications says e-mail is off.

| Mode     | When                                          | What happens                                                                                                               |
| -------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `resend` | key + from set                                | Mail is sent; Settings → Notifications logs subject and status (no body).                                                  |
| `log`    | no key, and `MAIL_LOG=true` or not production | Nothing leaves; each mail (with its body) is kept in the test outbox shown in Settings → Notifications. Use it on staging. |
| `off`    | production without a key                      | Nothing leaves; the log records "not sent (off)", subject only.                                                            |

Mails: access/invitation, password reset ("forgot password" on the login page), payment reminder
(N days before the due date), overdue notice (the day the grace period ends), report confirmed or
rejected, and "we miss you" (off by default). Each type has its own switch in Settings →
Notifications; the texts are in `apps/api/src/mail/templates.ts` and carry the gym's name. All are
transactional; nothing promotional is sent. The daily pass runs once per gym after 09:00 gym time.

## Turning it on (exact steps, once the final domain exists)

1. **Resend account** → Domains → _Add domain_ → the sending subdomain, e.g. `avisos.<domain>`
   (a subdomain keeps the main domain's reputation separate). Region: **EU (Ireland)**.
2. **DNS** at the domain's provider: add exactly the records Resend shows — the `MX` and `TXT`
   (SPF) on `send.avisos.<domain>`, and the `TXT` DKIM record `resend._domainkey.avisos.<domain>`.
   Optionally a DMARC record `_dmarc.<domain>` `v=DMARC1; p=none;` to start.
3. Wait until Resend shows the domain as **Verified** (minutes to a few hours).
4. Resend → API Keys → _Create_ → permission **Sending access**, restricted to that domain. Copy it
   once (Resend does not show it again).
5. Add to the production env file, starting from the **live** file on the server
   (`~/apps/bjj-production/.env`), never a reconstruction:

   ```
   RESEND_API_KEY=re_…
   MAIL_FROM="<Gym name> <avisos@avisos.<domain>>"
   ```

6. Store it as the `ENV_FILE` secret of the `production` environment (LF line endings, non-empty,
   no `\r`), and check the fresh timestamp:

   ```bash
   gh secret set ENV_FILE --env production -R samuelaure/bjj-app < production.env
   gh secret list --env production -R samuelaure/bjj-app
   ```

7. Deploy: `gh workflow run deploy.yml -R samuelaure/bjj-app -f environment=production`.
8. Check: Settings → Notifications shows "e-mails are being sent"; "Forgot password" on the
   login page with your own address delivers a mail; the log row says _Sent_.

Rotating the key: create a new one, repeat steps 5–7, then delete the old key in Resend.
