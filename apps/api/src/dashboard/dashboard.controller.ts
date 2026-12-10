import { Controller, Get, Injectable, Module } from '@nestjs/common';
import type { Belt, DashboardSummary } from '@bjj/shared';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { fromDbDate, gymDay, monthStart, toDbDate, weekdayOf } from '../common/gym-clock.js';
import { DbService } from '../db/db.service.js';
import { PaymentsModule, PaymentsService } from '../payments/payments.controller.js';

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const INACTIVE_DAYS = 14;
const TOP_ATTENDANCE = 5;

/**
 * Computed in memory from a handful of indexed queries: a gym has tens to a few hundred members,
 * so one round of findMany beats maintaining SQL aggregates until that stops being true.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly db: DbService,
    private readonly payments: PaymentsService,
  ) {}

  async summary(gymId: string): Promise<DashboardSummary> {
    const tx = this.db.tx;
    const gym = await tx.gym.findUniqueOrThrow({ where: { id: gymId } });
    const today = gymDay(gym.timezone);
    const from30 = addDays(today.date, -29);

    const [people, collected, schedules, recent, lastSeen, reportsPending] = await Promise.all([
      tx.person.findMany({
        where: { gymId, kind: { in: ['adult', 'kid'] }, archivedAt: null },
        include: { plan: true },
      }),
      tx.payment.findMany({
        where: { gymId, voidedAt: null, paidOn: { gte: monthStart(today.month) } },
        select: { amountCents: true },
      }),
      tx.classSchedule.findMany({ where: { gymId, active: true } }),
      tx.attendance.findMany({
        where: { gymId, present: true, classDate: { gte: toDbDate(from30) } },
        select: { scheduleId: true, classDate: true, personId: true },
      }),
      tx.attendance.groupBy({
        by: ['personId'],
        where: { gymId, present: true },
        _max: { classDate: true },
      }),
      tx.paymentReport.count({ where: { gymId, status: 'pending' } }),
    ]);

    const billing = await this.payments.billingFor(gymId, people);
    const withPlan = people.filter((p) => p.plan);
    const inStatus = (s: string) => withPlan.filter((p) => billing.get(p.id)!.status === s);
    const fee = (list: typeof people) => list.reduce((s, p) => s + (p.plan?.feeCents ?? 0), 0);
    const pending = inStatus('pending');
    const overdue = inStatus('overdue');
    const lapsed = inStatus('inactive');

    const weeks = [3, 2, 1, 0].map((w) => {
      const start = addDays(today.date, -7 * w - 6);
      const end = addDays(start, 6);
      const count = recent.filter((a) => {
        const d = fromDbDate(a.classDate);
        return d >= start && d <= end;
      }).length;
      return { start, count };
    });

    // Sessions held = scheduled occurrences in the window up to today, whether or not anyone was
    // marked: an empty class lowers the average, which is the point of showing it.
    const days = Array.from({ length: 30 }, (_, i) => addDays(from30, i));
    const byName = new Map<string, { sessions: number; count: number }>();
    for (const s of schedules) {
      const held = days.filter((d) => weekdayOf(d) === s.weekday).length;
      const count = recent.filter((a) => a.scheduleId === s.id).length;
      const agg = byName.get(s.name) ?? { sessions: 0, count: 0 };
      agg.sessions += held;
      agg.count += count;
      byName.set(s.name, agg);
    }
    const classes = [...byName.entries()]
      .map(([name, a]) => ({
        name,
        sessions: a.sessions,
        average: a.sessions ? Math.round((a.count / a.sessions) * 10) / 10 : 0,
      }))
      .sort((a, b) => b.average - a.average);

    const seen = new Map(lastSeen.map((r) => [r.personId, r._max.classDate]));
    const cutoff = addDays(today.date, -INACTIVE_DAYS);
    const inactive = people
      .map((p) => {
        const d = seen.get(p.id);
        return { p, last: d ? fromDbDate(d) : null };
      })
      // A member who joined less than two weeks ago is new, not absent.
      .filter(({ p, last }) => (last ?? fromDbDate(p.joinedOn)) < cutoff)
      .sort((a, b) => (a.last ?? '').localeCompare(b.last ?? ''))
      .map(({ p, last }) => ({
        personId: p.id,
        firstName: p.firstName,
        lastName: p.lastName,
        lastSeen: last,
      }));

    // Most classes in the window: the shortlist an instructor looks at before grading. Only a
    // count — the gym has no promotion requirements in the data yet (open decision).
    const perPerson = new Map<string, number>();
    for (const a of recent) perPerson.set(a.personId, (perPerson.get(a.personId) ?? 0) + 1);
    const topAttendance = people
      .filter((p) => (perPerson.get(p.id) ?? 0) > 0)
      .map((p) => ({
        personId: p.id,
        firstName: p.firstName,
        lastName: p.lastName,
        kind: p.kind as 'adult' | 'kid',
        belt: p.belt as Belt,
        stripes: p.stripes,
        classes: perPerson.get(p.id)!,
      }))
      .sort((a, b) => b.classes - a.classes || a.firstName.localeCompare(b.firstName, 'es'))
      .slice(0, TOP_ATTENDANCE);

    return {
      today: today.date,
      members: {
        total: people.length,
        adults: people.filter((p) => p.kind === 'adult').length,
        kids: people.filter((p) => p.kind === 'kid').length,
        withoutPlan: people.length - withPlan.length,
      },
      fees: {
        month: today.month,
        collectedCents: collected.reduce((s, c) => s + c.amountCents, 0),
        paid: inStatus('paid').length,
        pending: pending.length,
        pendingCents: fee(pending),
        overdue: overdue.length,
        overdueCents: fee(overdue),
        inactive: lapsed.length,
      },
      reportsPending,
      attendance: { last30Days: recent.length, weeks, classes },
      inactive,
      topAttendance,
    };
  }
}

@Controller('dashboard')
@Roles('admin')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  summary(@Auth() auth: AuthContext) {
    return this.dashboard.summary(auth.gymId!);
  }
}

@Module({
  imports: [PaymentsModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
