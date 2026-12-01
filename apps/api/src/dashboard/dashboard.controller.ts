import { Controller, Get, Injectable, Module } from '@nestjs/common';
import type { DashboardSummary } from '@bjj/shared';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { fromDbDate, gymDay, monthStart, toDbDate, weekdayOf } from '../common/gym-clock.js';
import { DbService } from '../db/db.service.js';

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const previousMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

const INACTIVE_DAYS = 14;

/**
 * Computed in memory from a handful of indexed queries: a gym has tens to a few hundred members,
 * so one round of findMany beats maintaining SQL aggregates until that stops being true.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly db: DbService) {}

  async summary(gymId: string): Promise<DashboardSummary> {
    const tx = this.db.tx;
    const gym = await tx.gym.findUniqueOrThrow({ where: { id: gymId } });
    const today = gymDay(gym.timezone);
    const prev = previousMonth(today.month);
    const from30 = addDays(today.date, -29);

    const [people, payments, schedules, recent, lastSeen] = await Promise.all([
      tx.person.findMany({
        where: { gymId, kind: { in: ['adult', 'kid'] }, archivedAt: null },
        include: { plan: true },
      }),
      tx.payment.findMany({
        where: {
          gymId,
          voidedAt: null,
          period: { in: [monthStart(today.month), monthStart(prev)] },
        },
      }),
      tx.classSchedule.findMany({ where: { gymId, active: true } }),
      tx.attendance.findMany({
        where: { gymId, present: true, classDate: { gte: toDbDate(from30) } },
        select: { scheduleId: true, classDate: true },
      }),
      tx.attendance.groupBy({
        by: ['personId'],
        where: { gymId, present: true },
        _max: { classDate: true },
      }),
    ]);

    const paidIn = (month: string) =>
      new Map(
        payments
          .filter((p) => fromDbDate(p.period).startsWith(month))
          .map((p) => [p.personId, p.amountCents]),
      );
    const paidNow = paidIn(today.month);
    const paidPrev = paidIn(prev);

    const withPlan = people.filter((p) => p.plan);
    const owingNow = withPlan.filter((p) => !paidNow.has(p.id));
    // Someone who joined this month could not owe last month's fee.
    const owingPrev = withPlan.filter(
      (p) => fromDbDate(p.joinedOn) < `${today.month}-01` && !paidPrev.has(p.id),
    );
    const fee = (list: typeof people) =>
      list.reduce((s, p) => s + (p.plan?.monthlyFeeCents ?? 0), 0);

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
        expectedCents: fee(withPlan),
        collectedCents: [...paidNow.values()].reduce((s, c) => s + c, 0),
        paid: paidNow.size,
        pending: owingNow.length,
        pendingCents: fee(owingNow),
      },
      previousMonth: { month: prev, pending: owingPrev.length, pendingCents: fee(owingPrev) },
      attendance: { last30Days: recent.length, weeks, classes },
      inactive,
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

@Module({ controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
