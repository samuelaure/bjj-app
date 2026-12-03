import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  pauseSchema,
  reactivateSchema,
  recordPaymentSchema,
  voidPaymentSchema,
  type PauseInput,
  type PaymentConcept,
  type Belt,
  type DeskEntry,
  type ExtraCharges,
  type DeskStatus,
  type MemberKind,
  type PaymentRow,
  type RecordPayment,
} from '@bjj/shared';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { addMonths, billingOf, type BillingRules, type Cover } from '../common/billing.js';
import { ApiError, conflict, notFound } from '../common/errors.js';
import { fromDbDate, gymDay, monthStart, toDbDate } from '../common/gym-clock.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';
import {
  Prisma,
  type MembershipAdjustment,
  type Payment,
  type PaymentMethod,
} from '../generated/prisma/client.js';

const STATUS_ORDER = { overdue: 0, inactive: 1, pending: 2, paid: 3, no_plan: 4 } as const;

/**
 * The app records what was paid and how (cash, Bizum, transfer…); it never moves money. Shared
 * by the desk screen, the member page, the portal and report approval, so "status" means the
 * same thing everywhere.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  async today(gymId: string) {
    const gym = await this.db.tx.gym.findUniqueOrThrow({ where: { id: gymId } });
    return gymDay(gym.timezone);
  }

  async rules(gymId: string): Promise<BillingRules> {
    const g = await this.db.tx.gym.findUniqueOrThrow({ where: { id: gymId } });
    return {
      graceDays: g.graceDays,
      dueSoonDays: g.dueSoonDays,
      inactiveAfterDays: g.inactiveAfterDays,
    };
  }

  /** Live membership payments per person, newest first. */
  async livePayments(gymId: string, personIds: string[]) {
    const rows = await this.db.tx.payment.findMany({
      where: { gymId, personId: { in: personIds }, voidedAt: null, concept: 'membership' },
      include: { method: true },
      orderBy: [{ period: 'desc' }, { createdAt: 'desc' }],
    });
    const by = new Map<string, typeof rows>();
    for (const r of rows) by.set(r.personId, [...(by.get(r.personId) ?? []), r]);
    return by;
  }

  /** Billing for people already loaded: payments, "not charged" months and pauses all cover. */
  async billingFor(
    gymId: string,
    people: Array<{ id: string; planId: string | null; billingDay: number | null; joinedOn: Date }>,
  ) {
    const ids = people.map((p) => p.id);
    const [today, rules, payments, adjustments] = await Promise.all([
      this.today(gymId),
      this.rules(gymId),
      this.livePayments(gymId, ids),
      this.db.tx.membershipAdjustment.findMany({
        where: { gymId, personId: { in: ids }, voidedAt: null },
      }),
    ]);
    const covers = new Map<string, Cover[]>();
    const add = (personId: string, c: Cover) =>
      covers.set(personId, [...(covers.get(personId) ?? []), c]);
    for (const [personId, rows] of payments) {
      for (const x of rows)
        add(personId, { month: fromDbDate(x.period).slice(0, 7), months: x.monthsCovered });
    }
    for (const x of adjustments) {
      add(x.personId, { month: fromDbDate(x.period).slice(0, 7), months: x.months });
    }
    // Current or upcoming pause per person (live pauses ending this month or later).
    const pauses = new Map<string, { from: string; until: string }>();
    for (const x of adjustments) {
      if (x.kind !== 'pause') continue;
      const from = fromDbDate(x.period).slice(0, 7);
      const until = addMonths(from, x.months - 1);
      if (until < today.month) continue;
      const cur = pauses.get(x.personId);
      if (!cur || from < cur.from) pauses.set(x.personId, { from, until });
    }
    return new Map(
      people.map((p) => [
        p.id,
        {
          pause: pauses.get(p.id) ?? null,
          pausedNow: (() => {
            const z = pauses.get(p.id);
            return z ? z.from <= today.month && today.month <= z.until : false;
          })(),
          ...billingOf(
            { planId: p.planId, billingDay: p.billingDay, joinedOn: fromDbDate(p.joinedOn) },
            covers.get(p.id) ?? [],
            today.date,
            rules,
          ),
          last: payments.get(p.id)?.[0] ?? null,
        },
      ]),
    );
  }

  /**
   * Insurance renews on each joining anniversary: it counts as paid for the current insurance year
   * when an insurance payment was made since 30 days before that year started (people pay a little
   * early). Registration is paid once. The minimum stay ends planStartedOn + minCommitmentMonths.
   */
  async extrasFor(
    gymId: string,
    people: Array<{
      id: string;
      joinedOn: Date;
      planStartedOn: Date | null;
      plan?: { minCommitmentMonths: number } | null;
    }>,
  ): Promise<Map<string, { extras: ExtraCharges; commitmentEndsOn: string | null }>> {
    const tx = this.db.tx;
    const [gym, today] = await Promise.all([
      tx.gym.findUniqueOrThrow({ where: { id: gymId } }),
      this.today(gymId),
    ]);
    const paid = await tx.payment.findMany({
      where: {
        gymId,
        personId: { in: people.map((p) => p.id) },
        voidedAt: null,
        concept: { in: ['insurance', 'registration'] },
      },
      select: { personId: true, concept: true, paidOn: true },
    });
    return new Map(
      people.map((p) => {
        const joined = fromDbDate(p.joinedOn);
        const year = Number(today.date.slice(0, 4));
        const md = joined.slice(5);
        // Last anniversary on or before today (29 Feb falls back to 28 Feb in common years).
        const anniversary = (y: number) =>
          md === '02-29' && new Date(Date.UTC(y, 1, 29)).getUTCMonth() !== 1
            ? `${y}-02-28`
            : `${y}-${md}`;
        let start = anniversary(year);
        if (start > today.date) start = anniversary(year - 1);
        if (start < joined) start = joined;
        const from = new Date(Date.parse(`${start}T00:00:00Z`) - 30 * 86_400_000);
        const mine = paid.filter((x) => x.personId === p.id);
        const insurancePaid = mine.some((x) => x.concept === 'insurance' && x.paidOn >= from);
        const renewsOn = anniversary(Number(start.slice(0, 4)) + 1);
        const extras: ExtraCharges = {
          insurance:
            gym.insuranceCents === null
              ? { status: 'none', renewsOn: null }
              : {
                  status: insurancePaid ? 'paid' : 'due',
                  renewsOn: insurancePaid ? renewsOn : null,
                },
          registration:
            gym.registrationCents === null
              ? 'none'
              : mine.some((x) => x.concept === 'registration')
                ? 'paid'
                : 'due',
        };
        let commitmentEndsOn: string | null = null;
        const months = p.plan?.minCommitmentMonths ?? 0;
        if (months > 0 && p.planStartedOn) {
          const s = fromDbDate(p.planStartedOn);
          const end = `${addMonths(s.slice(0, 7), months)}${s.slice(7)}`;
          if (end > today.date) commitmentEndsOn = end;
        }
        return [p.id, { extras, commitmentEndsOn }];
      }),
    );
  }

  async desk(gymId: string): Promise<DeskStatus> {
    const tx = this.db.tx;
    const people = await tx.person.findMany({
      where: { gymId, kind: { in: ['adult', 'kid'] }, archivedAt: null },
      include: { plan: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });
    const billing = await this.billingFor(gymId, people);
    const entries: DeskEntry[] = people.map((p) => {
      const b = billing.get(p.id)!;
      return {
        personId: p.id,
        firstName: p.firstName,
        lastName: p.lastName,
        kind: p.kind as MemberKind,
        // person_member_belt guarantees a belt on adult and kid rows.
        belt: p.belt as Belt,
        stripes: p.stripes,
        planName: p.plan?.name ?? null,
        feeCents: p.plan?.feeCents ?? null,
        periodMonths: p.plan?.periodMonths ?? null,
        status: b.status,
        nextDue: b.nextDue,
        daysLate: b.daysLate,
        lastPayment: b.last ? toRow(b.last, b.last.method) : null,
        isDemo: p.isDemo,
      };
    });
    entries.sort(
      (a, b) =>
        STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
        (a.nextDue ?? '').localeCompare(b.nextDue ?? ''),
    );
    return { today: (await this.today(gymId)).date, entries };
  }

  /** Full history of one member, voided rows included (they are part of the record). */
  async history(gymId: string, personId: string): Promise<PaymentRow[]> {
    const [rows, adjustments] = await Promise.all([
      this.db.tx.payment.findMany({
        where: { gymId, personId },
        include: { method: true },
        orderBy: [{ period: 'desc' }, { createdAt: 'desc' }],
      }),
      this.db.tx.membershipAdjustment.findMany({ where: { gymId, personId } }),
    ]);
    return [...rows.map((r) => toRow(r, r.method)), ...adjustments.map(adjustmentRow)].sort(
      (a, b) => b.month.localeCompare(a.month) || b.paidOn.localeCompare(a.paidOn),
    );
  }

  /**
   * "Reactivate membership" (the usual practice in gyms): billing restarts today — new billing
   * day = today — and the unpaid months before are recorded as "not charged" with the reason.
   * Nothing is deleted; the history shows the skipped months. Also brings an archived member back.
   */
  async reactivate(auth: AuthContext, personId: string, reason: string) {
    const gymId = auth.gymId!;
    const tx = this.db.tx;
    const person = await tx.person.findFirst({
      where: { id: personId, gymId, kind: { in: ['adult', 'kid'] } },
    });
    if (!person) throw notFound();
    if (!person.planId) throw new ApiError(HttpStatus.BAD_REQUEST, 'payments.no_plan');
    const today = await this.today(gymId);
    const b = (await this.billingFor(gymId, [person])).get(person.id)!;
    const waived: string[] = [];
    for (let m = b.nextPeriod!; m < today.month; m = addMonths(m, 1)) waived.push(m);
    if (waived.length > 0) {
      await tx.membershipAdjustment.create({
        data: {
          gymId,
          personId,
          kind: 'waiver',
          period: monthStart(waived[0]!),
          months: waived.length,
          reason,
          createdBy: auth.userId,
        },
      });
    }
    const billingDay = Math.min(28, Number(today.date.slice(8)));
    await tx.person.update({ where: { id: personId }, data: { billingDay, archivedAt: null } });
    await this.audit.record({
      entity: 'person',
      entityId: personId,
      action: 'reactivate',
      before: { billingDay: person.billingDay, archived: person.archivedAt !== null },
      after: { billingDay, waivedFrom: waived[0] ?? null, waivedMonths: waived.length, reason },
    });
  }

  /** Freeze whole months: they owe nothing and show as "paused" in the history. */
  async pause(auth: AuthContext, personId: string, input: PauseInput) {
    const gymId = auth.gymId!;
    const tx = this.db.tx;
    const person = await tx.person.findFirst({
      where: { id: personId, gymId, kind: { in: ['adult', 'kid'] }, archivedAt: null },
    });
    if (!person) throw notFound();
    if (input.from < (await this.today(gymId)).month) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'payments.pause_in_past');
    }
    const row = await tx.membershipAdjustment.create({
      data: {
        gymId,
        personId,
        kind: 'pause',
        period: monthStart(input.from),
        months: input.months,
        reason: input.reason,
        createdBy: auth.userId,
      },
    });
    await this.audit.record({
      entity: 'person',
      entityId: personId,
      action: 'pause',
      after: { adjustmentId: row.id, ...input },
    });
  }

  /**
   * End a pause early. A pause that has not started is voided; one already running is voided and
   * replaced by a pause for the months already elapsed (those stay owed-nothing).
   */
  async resume(auth: AuthContext, personId: string) {
    const gymId = auth.gymId!;
    const tx = this.db.tx;
    const month = (await this.today(gymId)).month;
    const pauses = await tx.membershipAdjustment.findMany({
      where: { gymId, personId, kind: 'pause', voidedAt: null },
    });
    const open = pauses.filter(
      (x) => addMonths(fromDbDate(x.period).slice(0, 7), x.months - 1) >= month,
    );
    if (open.length === 0) throw new ApiError(HttpStatus.BAD_REQUEST, 'payments.not_paused');
    for (const x of open) {
      const from = fromDbDate(x.period).slice(0, 7);
      await tx.membershipAdjustment.update({
        where: { id: x.id },
        data: { voidedAt: new Date(), voidReason: 'resume' },
      });
      let elapsed = 0;
      for (let m = from; m < month; m = addMonths(m, 1)) elapsed++;
      if (elapsed > 0) {
        await tx.membershipAdjustment.create({
          data: {
            gymId,
            personId,
            kind: 'pause',
            period: x.period,
            months: elapsed,
            reason: x.reason,
            createdBy: auth.userId,
          },
        });
      }
    }
    await this.audit.record({ entity: 'person', entityId: personId, action: 'resume' });
  }

  async voidAdjustment(gymId: string, id: string, reason: string) {
    const tx = this.db.tx;
    const row = await tx.membershipAdjustment.findFirst({ where: { id, gymId } });
    if (!row) throw notFound();
    if (row.voidedAt) throw conflict('payments.already_voided');
    await tx.membershipAdjustment.update({
      where: { id },
      data: { voidedAt: new Date(), voidReason: reason },
    });
    await this.audit.record({
      entity: 'person',
      entityId: row.personId,
      action: row.kind === 'pause' ? 'pause_void' : 'waiver_void',
      after: { adjustmentId: id, reason },
    });
  }

  async record(auth: AuthContext, input: RecordPayment): Promise<PaymentRow> {
    const row = await this.recordFor(auth.gymId!, auth.userId, input);
    return toRow(row, row.method);
  }

  /**
   * Books the member's next unpaid period (the plan's length) with the given method and amount.
   * Also the approval path of a reported payment.
   */
  async recordFor(
    gymId: string,
    userId: string,
    input: RecordPayment,
    source: 'desk' | 'portal' = 'desk',
  ) {
    const tx = this.db.tx;
    const person = await tx.person.findFirst({
      where: { id: input.personId, gymId, kind: { in: ['adult', 'kid'] }, archivedAt: null },
      include: { plan: true },
    });
    if (!person) throw notFound();
    const concept = input.concept ?? 'membership';
    const periods = input.periods ?? 1;
    if (concept === 'membership' && !person.plan) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'payments.no_plan');
    }
    const method = await tx.paymentMethod.findFirst({
      where: { id: input.methodId, gymId, active: true },
    });
    if (!method) throw new ApiError(HttpStatus.BAD_REQUEST, 'payments.invalid_method');

    const today = await this.today(gymId);
    // A one-off charge (insurance, registration…) is booked on the current month and covers no
    // membership period; only membership payments go through the billing rules.
    const b =
      concept === 'membership'
        ? (await this.billingFor(gymId, [person])).get(person.id)!
        : { nextPeriod: today.month };
    let row: Payment & { method: PaymentMethod | null };
    try {
      row = await tx.payment.create({
        data: {
          gymId,
          personId: person.id,
          period: monthStart(b.nextPeriod!),
          monthsCovered: concept === 'membership' ? person.plan!.periodMonths * periods : 1,
          concept,
          source,
          amountCents: input.amountCents,
          methodId: method.id,
          paidOn: toDbDate(today.date),
          recordedBy: userId,
        },
        include: { method: true },
      });
    } catch (e) {
      // payment_one_live_per_month: the same period booked twice (a double tap, or two people at
      // the desk). Throwing ends the request, so the aborted transaction is never reused.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw conflict('payments.already_paid');
      }
      throw e;
    }
    await this.audit.record({
      entity: 'payment',
      entityId: row.id,
      action: 'record',
      after: {
        personId: person.id,
        month: b.nextPeriod,
        concept,
        periods,
        amountCents: input.amountCents,
        method: method.name,
      },
    });
    return row;
  }

  async void(gymId: string, id: string, reason: string): Promise<void> {
    const tx = this.db.tx;
    const row = await tx.payment.findFirst({ where: { id, gymId }, include: { method: true } });
    if (!row) throw notFound();
    if (row.voidedAt) throw conflict('payments.already_voided');
    await tx.payment.update({ where: { id }, data: { voidedAt: new Date(), voidReason: reason } });
    await this.audit.record({
      entity: 'payment',
      entityId: id,
      action: 'void',
      before: toRow(row, row.method),
      after: { reason },
    });
  }
}

export function toRow(p: Payment, method: PaymentMethod | null): PaymentRow {
  return {
    id: p.id,
    kind: 'payment',
    concept: p.concept as PaymentConcept,
    reason: null,
    month: fromDbDate(p.period).slice(0, 7),
    monthsCovered: p.monthsCovered,
    amountCents: p.amountCents,
    paidOn: fromDbDate(p.paidOn),
    methodName: method?.name ?? null,
    voided: p.voidedAt !== null,
    voidReason: p.voidReason,
  };
}

function adjustmentRow(a: MembershipAdjustment): PaymentRow {
  return {
    id: a.id,
    kind: a.kind as 'waiver' | 'pause',
    concept: 'membership',
    reason: a.reason,
    month: fromDbDate(a.period).slice(0, 7),
    monthsCovered: a.months,
    amountCents: 0,
    paidOn: a.createdAt.toISOString().slice(0, 10),
    methodName: null,
    voided: a.voidedAt !== null,
    voidReason: a.voidReason,
  };
}

@Controller('payments')
@Roles('admin', 'reception')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  desk(@Auth() auth: AuthContext) {
    return this.payments.desk(auth.gymId!);
  }

  @Get('person/:personId')
  history(@Auth() auth: AuthContext, @Param('personId', new ParseUUIDPipe()) personId: string) {
    return this.payments.history(auth.gymId!, personId);
  }

  @Post()
  record(@Auth() auth: AuthContext, @Body(new ZodPipe(recordPaymentSchema)) body: RecordPayment) {
    return this.payments.record(auth, body);
  }

  @Post('person/:personId/reactivate')
  @HttpCode(204)
  reactivate(
    @Auth() auth: AuthContext,
    @Param('personId', new ParseUUIDPipe()) personId: string,
    @Body(new ZodPipe(reactivateSchema)) body: { reason: string },
  ) {
    return this.payments.reactivate(auth, personId, body.reason);
  }

  @Post('person/:personId/pause')
  @HttpCode(204)
  pause(
    @Auth() auth: AuthContext,
    @Param('personId', new ParseUUIDPipe()) personId: string,
    @Body(new ZodPipe(pauseSchema)) body: PauseInput,
  ) {
    return this.payments.pause(auth, personId, body);
  }

  @Post('person/:personId/resume')
  @HttpCode(204)
  resume(@Auth() auth: AuthContext, @Param('personId', new ParseUUIDPipe()) personId: string) {
    return this.payments.resume(auth, personId);
  }

  @Post('adjustments/:id/void')
  @HttpCode(204)
  voidAdjustment(
    @Auth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(voidPaymentSchema)) body: { reason: string },
  ) {
    return this.payments.voidAdjustment(auth.gymId!, id, body.reason);
  }

  @Post(':id/void')
  @HttpCode(204)
  void(
    @Auth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(voidPaymentSchema)) body: { reason: string },
  ) {
    return this.payments.void(auth.gymId!, id, body.reason);
  }
}

@Module({
  controllers: [PaymentsController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
