import { Injectable, Logger } from '@nestjs/common';
import {
  DEFAULT_NOTIFICATIONS,
  notificationSettingsSchema,
  type EmailType,
  type NotificationSettings,
} from '@bjj/shared';
import { loadConfig } from '../config.js';
import { DbService } from '../db/db.service.js';
import { render, toHtml } from './templates.js';

export type MailMode = 'resend' | 'log' | 'off';

/**
 * Sends through Resend when configured, otherwise writes to the test outbox (dev/staging) or does
 * nothing (production without a key). Never throws: a mail that fails must not undo the action
 * that triggered it — the failure is recorded in email_log instead.
 */
@Injectable()
export class MailService {
  private readonly log = new Logger(MailService.name);

  constructor(private readonly db: DbService) {}

  mode(): MailMode {
    const c = loadConfig();
    if (c.RESEND_API_KEY && c.MAIL_FROM) return 'resend';
    const logOn = c.MAIL_LOG ? c.MAIL_LOG === 'true' : c.NODE_ENV !== 'production';
    return logOn ? 'log' : 'off';
  }

  async settings(gymId: string): Promise<NotificationSettings> {
    const gym = await this.db.tx.gym.findUniqueOrThrow({ where: { id: gymId } });
    const parsed = notificationSettingsSchema.partial().safeParse(gym.notificationSettings ?? {});
    return { ...DEFAULT_NOTIFICATIONS, ...(parsed.success ? parsed.data : {}) };
  }

  /** Has this mail (person, type, ref) already gone out or been logged? Reminders send once. */
  async alreadySent(personId: string, type: EmailType, ref: string) {
    return (
      (await this.db.tx.emailLog.count({
        where: { personId, type, ref, status: { in: ['sent', 'logged'] } },
      })) > 0
    );
  }

  async send(o: {
    gymId: string;
    type: EmailType;
    to: string;
    personId?: string | null;
    ref?: string | null;
    data: Record<string, string>;
  }): Promise<void> {
    try {
      const tx = this.db.tx;
      const settings = await this.settings(o.gymId);
      if (!settings[o.type]) return;
      const gym = await tx.gym.findUniqueOrThrow({ where: { id: o.gymId } });
      const mail = render(o.type, gym.name, o.data);
      const mode = this.mode();
      let status: 'sent' | 'logged' | 'skipped' | 'failed' = mode === 'log' ? 'logged' : 'skipped';
      let error: string | null = null;
      let providerId: string | null = null;
      if (mode === 'resend') {
        const c = loadConfig();
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${c.RESEND_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: c.MAIL_FROM,
            to: [o.to],
            subject: mail.subject,
            text: mail.text,
            html: toHtml(mail.text),
          }),
          signal: AbortSignal.timeout(10_000),
        });
        const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
        if (res.ok) {
          status = 'sent';
          providerId = body.id ?? null;
        } else {
          status = 'failed';
          error = `${res.status} ${body.message ?? ''}`.slice(0, 300);
        }
      }
      await tx.emailLog.create({
        data: {
          gymId: o.gymId,
          type: o.type,
          toAddress: o.to,
          personId: o.personId ?? null,
          ref: o.ref ?? null,
          subject: mail.subject,
          // Bodies can carry one-time links: kept only in the test outbox.
          body: mode === 'log' ? mail.text : null,
          status,
          error,
          providerId,
        },
      });
      if (status === 'failed') this.log.warn(`mail ${o.type} failed: ${error}`);
    } catch (e) {
      this.log.error(`mail ${o.type} not recorded: ${String(e)}`);
    }
  }
}
