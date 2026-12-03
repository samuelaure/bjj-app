import {
  Body,
  Controller,
  Get,
  Global,
  HttpCode,
  Injectable,
  Logger,
  Module,
  OnApplicationShutdown,
  OnModuleInit,
  Post,
  Put,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  forgotPasswordSchema,
  notificationSettingsSchema,
  type EmailLogRow,
  type NotificationSettings,
  type NotificationsView,
} from '@bjj/shared';
import { AuditService } from '../audit/audit.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Public, Roles } from '../auth/decorators.js';
import { fromDbDate, gymDay, gymMinuteOfDay, toDbDate } from '../common/gym-clock.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { loadConfig } from '../config.js';
import { DbService } from '../db/db.service.js';
import { PrismaService } from '../db/prisma.service.js';
import { PaymentsModule, PaymentsService } from '../payments/payments.controller.js';
import { MailService } from './mail.service.js';

const formatDate = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${Number(d)}/${Number(m)}/${y}`;
};

/**
 * The daily pass: payment reminders (N days before the due date), overdue notices (the day the
 * grace period ends) and, if the gym turned it on, "we miss you". Runs once per gym per day after
 * 09:00 gym time, checked every 30 minutes — a single API instance, so no lock is needed (if the
 * API is ever scaled out, this needs a job queue or an advisory lock). Each mail goes out once:
 * email_log (person, type, ref) is the "already sent" record.
 */
@Injectable()
export class NotificationsService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger(NotificationsService.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly db: DbService,
    private readonly mail: MailService,
    private readonly payments: PaymentsService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    if (loadConfig().NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick(), 30 * 60_000);
    setTimeout(() => void this.tick(), 60_000);
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick() {
    // With e-mail off there is nothing to send, and "already sent" only counts sent/logged mails:
    // running anyway would add a "not sent" row per overdue member every day.
    if (this.mail.mode() === 'off') return;
    try {
      const gyms = await this.db.run({ userId: null, gymId: null }, (tx) =>
        tx.gym.findMany({ where: { status: 'active' }, select: { id: true, timezone: true } }),
      );
      for (const g of gyms) {
        if (gymMinuteOfDay(g.timezone) < 9 * 60) continue;
        await this.db.run({ userId: null, gymId: g.id }, () => this.runFor(g.id));
      }
    } catch (e) {
      this.log.error(`daily notifications: ${String(e)}`);
    }
  }

  /** One gym's pass (inside its DB context). Public for the tests. */
  async runFor(gymId: string, force = false): Promise<number> {
    const tx = this.db.tx;
    const gym = await tx.gym.findUniqueOrThrow({ where: { id: gymId } });
    const today = gymDay(gym.timezone);
    if (!force && gym.notificationsRanOn && fromDbDate(gym.notificationsRanOn) === today.date)
      return 0;
    const settings = await this.mail.settings(gymId);
    const people = await tx.person.findMany({
      where: { gymId, kind: { in: ['adult', 'kid'] }, archivedAt: null, planId: { not: null } },
      include: { guardian: true },
    });
    const billing = await this.payments.billingFor(gymId, people);
    let sent = 0;
    const addressOf = (p: (typeof people)[number]) =>
      p.kind === 'kid' ? (p.guardian?.email ?? null) : p.email;
    const nameOf = (p: (typeof people)[number]) =>
      p.kind === 'kid' ? (p.guardian?.firstName ?? '') : p.firstName;
    for (const p of people) {
      const b = billing.get(p.id)!;
      const to = addressOf(p);
      if (!to || !b.nextDue || b.pausedNow) continue;
      const daysToDue = Math.round(
        (Date.parse(`${b.nextDue}T00:00:00Z`) - Date.parse(`${today.date}T00:00:00Z`)) / 86_400_000,
      );
      const data = {
        name: nameOf(p),
        date: formatDate(b.nextDue),
        forName: p.kind === 'kid' ? p.firstName : '',
      };
      if (settings.payment_reminder && daysToDue === settings.reminderDaysBefore) {
        if (!(await this.mail.alreadySent(p.id, 'payment_reminder', b.nextDue))) {
          await this.mail.send({
            gymId,
            type: 'payment_reminder',
            to,
            personId: p.id,
            ref: b.nextDue,
            data,
          });
          sent++;
        }
      }
      if (settings.payment_overdue && b.status === 'overdue') {
        if (!(await this.mail.alreadySent(p.id, 'payment_overdue', b.nextDue))) {
          await this.mail.send({
            gymId,
            type: 'payment_overdue',
            to,
            personId: p.id,
            ref: b.nextDue,
            data,
          });
          sent++;
        }
      }
    }
    if (settings.we_miss_you) {
      const since = new Date(
        Date.parse(`${today.date}T00:00:00Z`) - settings.weMissYouDays * 86_400_000,
      );
      const seen = await tx.attendance.groupBy({
        by: ['personId'],
        where: { gymId, present: true },
        _max: { classDate: true },
      });
      const last = new Map(seen.map((s) => [s.personId, s._max.classDate]));
      for (const p of people) {
        const at = last.get(p.id);
        const to = addressOf(p);
        // Only people who did come at some point, and stopped: never-seen members are new.
        if (!to || !at || at >= since) continue;
        const ref = fromDbDate(at);
        if (await this.mail.alreadySent(p.id, 'we_miss_you', ref)) continue;
        await this.mail.send({
          gymId,
          type: 'we_miss_you',
          to,
          personId: p.id,
          ref,
          data: { name: nameOf(p) },
        });
        sent++;
      }
    }
    await tx.gym.update({
      where: { id: gymId },
      data: { notificationsRanOn: toDbDate(today.date) },
    });
    return sent;
  }

  async view(gymId: string): Promise<NotificationsView> {
    const rows = await this.db.tx.emailLog.findMany({
      where: { gymId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return {
      mode: this.mail.mode(),
      settings: await this.mail.settings(gymId),
      recent: rows.map((r): EmailLogRow => ({
        id: r.id,
        type: r.type as EmailLogRow['type'],
        to: r.toAddress,
        subject: r.subject,
        body: r.body,
        status: r.status as EmailLogRow['status'],
        error: r.error,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  async save(gymId: string, settings: NotificationSettings) {
    await this.db.tx.gym.update({ where: { id: gymId }, data: { notificationSettings: settings } });
    await this.audit.record({
      entity: 'gym',
      entityId: gymId,
      action: 'notifications',
      after: settings,
    });
  }
}

@Controller()
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
    private readonly auth: AuthService,
    private readonly db: DbService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('settings/notifications')
  @Roles('admin')
  view(@Auth() auth: AuthContext) {
    return this.notifications.view(auth.gymId!);
  }

  @Put('settings/notifications')
  @HttpCode(204)
  @Roles('admin')
  save(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(notificationSettingsSchema)) body: NotificationSettings,
  ) {
    return this.notifications.save(auth.gymId!, body);
  }

  /** Run today's pass now (admin): lets the gym see the effect of a change without waiting. */
  @Post('settings/notifications/run')
  @Roles('admin')
  async run(@Auth() auth: AuthContext) {
    return { sent: await this.notifications.runFor(auth.gymId!, true) };
  }

  /**
   * "Forgot password": always 204, whether or not the address exists (no account enumeration).
   * With e-mail off it does nothing — the desk issues the link by hand, as before. The link goes
   * only to the account's own address, which is what proves ownership.
   */
  @Post('auth/password/forgot')
  @Public()
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 15 * 60_000 } })
  async forgot(@Body(new ZodPipe(forgotPasswordSchema)) body: { email: string }) {
    if (this.mail.mode() === 'off') return;
    const [account] = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM app_find_login_account(${body.email})`;
    if (!account) return;
    // Any gym the account belongs to signs the mail and records it.
    const role = await this.db.run({ userId: account.id, gymId: null }, (tx) =>
      tx.gymRoleAssignment.findFirst({ where: { userId: account.id } }),
    );
    if (!role) return;
    await this.db.run({ userId: null, gymId: role.gymId }, async (tx) => {
      const url = await this.auth.issuePasswordLink(tx, account.id, { skipGymCheck: true });
      if (url) {
        await this.mail.send({
          gymId: role.gymId,
          type: 'password_reset',
          to: body.email,
          data: { url },
        });
      }
    });
  }
}

/** Global: every module can send mail through MailService without importing this one. */
@Global()
@Module({
  imports: [AuthModule, PaymentsModule],
  controllers: [NotificationsController],
  providers: [MailService, NotificationsService],
  exports: [MailService],
})
export class MailModule {}
