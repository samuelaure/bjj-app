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
  recordPaymentSchema,
  voidPaymentSchema,
  type Belt,
  type DeskEntry,
  type DeskStatus,
  type MemberKind,
  type PaymentRow,
  type RecordPayment,
} from '@bjj/shared';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { billingOf } from '../common/billing.js';
import { ApiError, conflict, notFound } from '../common/errors.js';
import { fromDbDate, gymDay, monthStart, toDbDate } from '../common/gym-clock.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';
import { Prisma, type Payment, type PaymentMethod } from '../generated/prisma/client.js';

const STATUS_ORDER = { overdue: 0, pending: 1, paid: 2, no_plan: 3 } as const;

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

  /** Live payments per person, newest first. */
  async livePayments(gymId: string, personIds: string[]) {
    const rows = await this.db.tx.payment.findMany({
      where: { gymId, personId: { in: personIds }, voidedAt: null },
      include: { method: true },
      orderBy: [{ period: 'desc' }, { createdAt: 'desc' }],
    });
    const by = new Map<string, typeof rows>();
    for (const r of rows) by.set(r.personId, [...(by.get(r.personId) ?? []), r]);
    return by;
  }

  /** Billing for people already loaded with their plan. */
  async billingFor(
    gymId: string,
    people: Array<{ id: string; planId: string | null; billingDay: number | null; joinedOn: Date }>,
  ) {
    const today = (await this.today(gymId)).date;
    const payments = await this.livePayments(
      gymId,
      people.map((p) => p.id),
    );
    return new Map(
      people.map((p) => [
        p.id,
        {
          ...billingOf(
            { planId: p.planId, billingDay: p.billingDay, joinedOn: fromDbDate(p.joinedOn) },
            (payments.get(p.id) ?? []).map((x) => ({
              month: fromDbDate(x.period).slice(0, 7),
              monthsCovered: x.monthsCovered,
            })),
            today,
          ),
          last: payments.get(p.id)?.[0] ?? null,
        },
      ]),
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
    const rows = await this.db.tx.payment.findMany({
      where: { gymId, personId },
      include: { method: true },
      orderBy: [{ period: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((r) => toRow(r, r.method));
  }

  async record(auth: AuthContext, input: RecordPayment): Promise<PaymentRow> {
    const row = await this.recordFor(auth.gymId!, auth.userId, input);
    return toRow(row, row.method);
  }

  /**
   * Books the member's next unpaid period (the plan's length) with the given method and amount.
   * Also the approval path of a reported payment.
   */
  async recordFor(gymId: string, userId: string, input: RecordPayment) {
    const tx = this.db.tx;
    const person = await tx.person.findFirst({
      where: { id: input.personId, gymId, kind: { in: ['adult', 'kid'] }, archivedAt: null },
      include: { plan: true },
    });
    if (!person) throw notFound();
    if (!person.plan) throw new ApiError(HttpStatus.BAD_REQUEST, 'payments.no_plan');
    const method = await tx.paymentMethod.findFirst({
      where: { id: input.methodId, gymId, active: true },
    });
    if (!method) throw new ApiError(HttpStatus.BAD_REQUEST, 'payments.invalid_method');

    const b = (await this.billingFor(gymId, [person])).get(person.id)!;
    const today = await this.today(gymId);
    let row: Payment & { method: PaymentMethod | null };
    try {
      row = await tx.payment.create({
        data: {
          gymId,
          personId: person.id,
          period: monthStart(b.nextPeriod!),
          monthsCovered: person.plan.periodMonths,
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
        monthsCovered: person.plan.periodMonths,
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
    month: fromDbDate(p.period).slice(0, 7),
    monthsCovered: p.monthsCovered,
    amountCents: p.amountCents,
    paidOn: fromDbDate(p.paidOn),
    methodName: method?.name ?? null,
    voided: p.voidedAt !== null,
    voidReason: p.voidReason,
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
