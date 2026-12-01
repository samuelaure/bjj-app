import {
  Body,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  monthSchema,
  recordPaymentSchema,
  voidPaymentSchema,
  type MemberKind,
  type MonthStatus,
  type PaymentRow,
  type RecordPayment,
} from '@bjj/shared';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { conflict, notFound } from '../common/errors.js';
import { fromDbDate, gymDay, monthStart, toDbDate } from '../common/gym-clock.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';
import { Prisma, type Payment } from '../generated/prisma/client.js';

/** Cash only: the app records what was handed over at the desk, it never charges anything. */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  /** Every active member with their status for one month (default: the gym's current month). */
  async monthStatus(gymId: string, month?: string): Promise<MonthStatus> {
    const tx = this.db.tx;
    const current = (await this.today(gymId)).month;
    const m = month ?? current;
    const [people, payments] = await Promise.all([
      tx.person.findMany({
        where: { gymId, kind: { in: ['adult', 'kid'] }, archivedAt: null },
        include: { plan: true },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      }),
      tx.payment.findMany({ where: { gymId, period: monthStart(m), voidedAt: null } }),
    ]);
    const byPerson = new Map(payments.map((p) => [p.personId, p]));
    return {
      month: m,
      isCurrent: m === current,
      entries: people.map((p) => {
        const payment = byPerson.get(p.id);
        return {
          personId: p.id,
          firstName: p.firstName,
          lastName: p.lastName,
          kind: p.kind as MemberKind,
          planName: p.plan?.name ?? null,
          monthlyFeeCents: p.plan?.monthlyFeeCents ?? null,
          // A payment counts even without a plan (paid a one-off month); no plan and no payment
          // means there was nothing to owe.
          status: payment ? 'paid' : p.planId ? 'pending' : 'no_plan',
          payment: payment ? toRow(payment) : null,
        };
      }),
    };
  }

  async record(auth: AuthContext, input: RecordPayment): Promise<PaymentRow> {
    const gymId = auth.gymId!;
    const tx = this.db.tx;
    const person = await tx.person.findFirst({
      where: { id: input.personId, gymId, kind: { in: ['adult', 'kid'] }, archivedAt: null },
    });
    if (!person) throw notFound();
    const today = await this.today(gymId);

    let row: Payment;
    try {
      row = await this.insert(gymId, auth.userId, input, today.date);
    } catch (e) {
      // payment_one_live_per_month: this member already has a live payment for that month (a
      // double tap, or two people at the desk). Not a crash: tell the user it is already paid.
      // Throwing ends the request, so the aborted transaction is rolled back and never reused.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw conflict('payments.already_paid');
      }
      throw e;
    }
    await this.audit.record({
      entity: 'payment',
      entityId: row.id,
      action: 'record',
      after: { personId: input.personId, month: input.month, amountCents: input.amountCents },
    });
    return toRow(row);
  }

  async void(gymId: string, id: string, reason: string): Promise<void> {
    const tx = this.db.tx;
    const row = await tx.payment.findFirst({ where: { id, gymId } });
    if (!row) throw notFound();
    if (row.voidedAt) throw conflict('payments.already_voided');
    await tx.payment.update({ where: { id }, data: { voidedAt: new Date(), voidReason: reason } });
    await this.audit.record({
      entity: 'payment',
      entityId: id,
      action: 'void',
      before: toRow(row),
      after: { reason },
    });
  }

  private insert(gymId: string, userId: string, input: RecordPayment, paidOn: string) {
    return this.db.tx.payment.create({
      data: {
        gymId,
        personId: input.personId,
        period: monthStart(input.month),
        amountCents: input.amountCents,
        paidOn: toDbDate(paidOn),
        recordedBy: userId,
      },
    });
  }

  private async today(gymId: string) {
    const gym = await this.db.tx.gym.findUniqueOrThrow({ where: { id: gymId } });
    return gymDay(gym.timezone);
  }
}

function toRow(p: Payment): PaymentRow {
  return {
    id: p.id,
    month: fromDbDate(p.period).slice(0, 7),
    amountCents: p.amountCents,
    paidOn: fromDbDate(p.paidOn),
  };
}

@Controller('payments')
@Roles('admin', 'reception')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  monthStatus(
    @Auth() auth: AuthContext,
    @Query('month', new ZodPipe(monthSchema.optional())) month?: string,
  ) {
    return this.payments.monthStatus(auth.gymId!, month);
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

@Module({ controllers: [PaymentsController], providers: [PaymentsService] })
export class PaymentsModule {}
