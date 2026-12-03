import { Controller, Get, Injectable, Module } from '@nestjs/common';
import type { FinanceSummary } from '@bjj/shared';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { addMonths } from '../common/billing.js';
import { fromDbDate, monthStart } from '../common/gym-clock.js';
import { DbService } from '../db/db.service.js';
import { PaymentsModule, PaymentsService } from '../payments/payments.controller.js';

const HISTORY_MONTHS = 6;

/**
 * The admin's finance panel, computed on request from payments, plans, adjustments and the audit
 * log (a gym has tens to a few hundred members: no aggregates to keep in sync). Method per figure:
 *
 * - expected monthly: every active membership's fee ÷ its period in months (a 150 € quarterly
 *   plan counts 50 €/month). Paused, inactive and archived members are not expected to pay.
 * - late / unpaid rate: for each of the last ≤6 complete months and each member whose plan was
 *   due that month (joined before it, not paused), was the month covered by a payment, and was
 *   that payment made by the due date + grace days? Never covered (or "not charged") = unpaid.
 * - adjusted expected: expected × (1 − unpaid rate).
 * - projection (3 months): expected membership (held flat: joins and leaves of the last 3
 *   months roughly cancel at this size, and with short history any trend would be invented),
 *   plus insurance renewals falling in that month and registrations at last-3-months join pace.
 */
@Injectable()
export class FinanceService {
  constructor(
    private readonly db: DbService,
    private readonly payments: PaymentsService,
  ) {}

  async summary(gymId: string): Promise<FinanceSummary> {
    const tx = this.db.tx;
    const gym = await tx.gym.findUniqueOrThrow({ where: { id: gymId } });
    const today = await this.payments.today(gymId);
    const historyStart = addMonths(today.month, -HISTORY_MONTHS);
    const [people, monthPayments, history, adjustments, leaves] = await Promise.all([
      tx.person.findMany({
        where: { gymId, kind: { in: ['adult', 'kid'] } },
        include: { plan: true },
      }),
      tx.payment.findMany({
        where: { gymId, voidedAt: null, paidOn: { gte: monthStart(today.month) } },
        include: { method: true },
      }),
      tx.payment.findMany({
        where: {
          gymId,
          voidedAt: null,
          concept: 'membership',
          period: { gte: monthStart(addMonths(historyStart, -12)) },
        },
        select: { personId: true, period: true, monthsCovered: true, paidOn: true },
      }),
      tx.membershipAdjustment.findMany({ where: { gymId, voidedAt: null } }),
      tx.auditLog.findMany({
        where: {
          gymId,
          entity: 'person',
          action: 'archive',
          at: { gte: new Date(`${addMonths(today.month, -3)}-01T00:00:00Z`) },
        },
        select: { at: true },
      }),
    ]);

    const current = people.filter((p) => !p.archivedAt);
    const billing = await this.payments.billingFor(gymId, current);
    const active = current.filter((p) => {
      const b = billing.get(p.id)!;
      return p.plan && !b.pausedNow && b.status !== 'inactive' && b.status !== 'no_plan';
    });
    const monthly = (p: (typeof people)[number]) =>
      p.plan ? Math.round(p.plan.feeCents / p.plan.periodMonths) : 0;
    const expectedMonthlyCents = active.reduce((s, p) => s + monthly(p), 0);

    const pendingP = current.filter((p) => billing.get(p.id)!.status === 'pending');
    const overdueP = current.filter((p) => billing.get(p.id)!.status === 'overdue');
    const fee = (list: typeof people) => list.reduce((s, p) => s + (p.plan?.feeCents ?? 0), 0);

    // ---- late / unpaid rate over the last complete months
    const coveredBy = new Map<string, Map<string, string>>(); // person → month → paidOn
    for (const x of history) {
      const from = fromDbDate(x.period).slice(0, 7);
      const m = coveredBy.get(x.personId) ?? new Map<string, string>();
      for (let i = 0; i < x.monthsCovered; i++) m.set(addMonths(from, i), fromDbDate(x.paidOn));
      coveredBy.set(x.personId, m);
    }
    const paused = new Set<string>();
    for (const a of adjustments) {
      if (a.kind !== 'pause') continue;
      const from = fromDbDate(a.period).slice(0, 7);
      for (let i = 0; i < a.months; i++) paused.add(`${a.personId}|${addMonths(from, i)}`);
    }
    let due = 0;
    let late = 0;
    let unpaid = 0;
    const monthsWithData = new Set<string>();
    for (let m = historyStart; m < today.month; m = addMonths(m, 1)) {
      for (const p of people) {
        if (!p.plan || !p.billingDay) continue;
        if (fromDbDate(p.joinedOn).slice(0, 7) >= m) continue;
        if (p.archivedAt && fromDbDate(p.archivedAt).slice(0, 7) <= m) continue;
        if (paused.has(`${p.id}|${m}`)) continue;
        const map = coveredBy.get(p.id);
        // Only months after the member's first recorded payment: earlier ones predate the app.
        const first = map ? [...map.keys()].sort()[0] : undefined;
        if (!first || m < first) continue;
        due++;
        monthsWithData.add(m);
        const paidOn = map!.get(m);
        if (!paidOn) {
          unpaid++;
          continue;
        }
        const dueDate = `${m}-${String(p.billingDay).padStart(2, '0')}`;
        const limit = new Date(Date.parse(`${dueDate}T00:00:00Z`) + gym.graceDays * 86_400_000)
          .toISOString()
          .slice(0, 10);
        if (paidOn > limit) late++;
      }
    }
    const lateRate = due ? (late + unpaid) / due : 0;
    const unpaidRate = due ? unpaid / due : 0;

    // ---- breakdowns
    const planAgg = new Map<string, { members: number; monthlyCents: number }>();
    for (const p of active) {
      const a = planAgg.get(p.plan!.name) ?? { members: 0, monthlyCents: 0 };
      a.members++;
      a.monthlyCents += monthly(p);
      planAgg.set(p.plan!.name, a);
    }
    const methodAgg = new Map<string, { cents: number; count: number }>();
    for (const x of monthPayments) {
      const name = x.method?.name ?? '—';
      const a = methodAgg.get(name) ?? { cents: 0, count: 0 };
      a.cents += x.amountCents;
      a.count++;
      methodAgg.set(name, a);
    }

    // ---- joins, leaves, churn
    const monthOf = (d: Date) => fromDbDate(d).slice(0, 7);
    const joinsThisMonth = people.filter((p) => monthOf(p.joinedOn) === today.month).length;
    const leavesThisMonth = leaves.filter(
      (l) => l.at.toISOString().slice(0, 7) === today.month,
    ).length;
    const atStart = people.filter(
      (p) =>
        monthOf(p.joinedOn) < today.month &&
        (!p.archivedAt || monthOf(p.archivedAt) >= today.month),
    ).length;
    const joins3 = people.filter(
      (p) => monthOf(p.joinedOn) >= addMonths(today.month, -3) && monthOf(p.joinedOn) < today.month,
    ).length;

    // ---- projection
    const projection = [1, 2, 3].map((k) => {
      const month = addMonths(today.month, k);
      const renewals = current.filter(
        (p) => monthOf(p.joinedOn).slice(5) === month.slice(5) && monthOf(p.joinedOn) < month,
      ).length;
      const insuranceCents = (gym.insuranceCents ?? 0) * renewals;
      const registrationCents = Math.round(((gym.registrationCents ?? 0) * joins3) / 3);
      const membershipCents = expectedMonthlyCents;
      return {
        month,
        membershipCents,
        insuranceCents,
        registrationCents,
        totalCents: membershipCents + insuranceCents + registrationCents,
      };
    });

    return {
      today: today.date,
      month: today.month,
      expectedMonthlyCents,
      collectedCents: monthPayments.reduce((s, x) => s + x.amountCents, 0),
      collectedMembershipCents: monthPayments
        .filter((x) => x.concept === 'membership')
        .reduce((s, x) => s + x.amountCents, 0),
      pending: { count: pendingP.length, cents: fee(pendingP) },
      overdue: { count: overdueP.length, cents: fee(overdueP) },
      lateRate,
      unpaidRate,
      monthsOfData: monthsWithData.size,
      adjustedExpectedCents: Math.round(expectedMonthlyCents * (1 - unpaidRate)),
      activeMembers: active.length,
      avgPerMemberCents: active.length ? Math.round(expectedMonthlyCents / active.length) : 0,
      byPlan: [...planAgg.entries()]
        .map(([name, a]) => ({ name, ...a }))
        .sort((a, b) => b.monthlyCents - a.monthlyCents),
      byMethod: [...methodAgg.entries()]
        .map(([name, a]) => ({ name, ...a }))
        .sort((a, b) => b.cents - a.cents),
      joinsThisMonth,
      leavesThisMonth,
      churnRate: atStart ? leavesThisMonth / atStart : 0,
      projection,
      estimate: monthsWithData.size < 3,
    };
  }
}

@Controller('finance')
@Roles('admin')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get()
  summary(@Auth() auth: AuthContext) {
    return this.finance.summary(auth.gymId!);
  }
}

@Module({
  imports: [PaymentsModule],
  controllers: [FinanceController],
  providers: [FinanceService],
})
export class FinanceModule {}
