import type { PaymentStatus } from '@bjj/shared';

export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

const dayDiff = (a: string, b: string) =>
  Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);

/** The gym's billing rules (Settings). Defaults agreed with the gym on 2026-12-02. */
export type BillingRules = {
  /** Days after the due date before "pending" turns "overdue". */
  graceDays: number;
  /** Days before the due date from which a member shows as "pending". */
  dueSoonDays: number;
  /** Days past the due date after which the member is "inactive". */
  inactiveAfterDays: number;
};
export const DEFAULT_RULES: BillingRules = { graceDays: 5, dueSoonDays: 7, inactiveAfterDays: 60 };

/** Something that covers months: a payment, a "not charged" waiver or a pause. */
export type Cover = { month: string; months: number };

export type Billing = {
  status: PaymentStatus;
  /** YYYY-MM-DD the first unpaid period falls due. */
  nextDue: string | null;
  /** YYYY-MM: the month the next payment will cover first. */
  nextPeriod: string | null;
  /** Days past the due date (0 when not late). */
  daysLate: number;
};

/**
 * Each member has their own billing day. Payments, waivers ("not charged") and pauses each cover
 * a run of months. The next period is the first month not covered, counting from the earliest
 * covered month (or the joining month if nothing was ever covered) — so a gap left between two
 * payments is still owed, while years before the first payment on record are not.
 *
 * Status from the next due date: paid until `dueSoonDays` before it, pending until `graceDays`
 * after it, then overdue, and inactive after `inactiveAfterDays`. Inactive is derived, never
 * stored (brief §6: states are computed), so a payment brings the member straight back.
 */
export function billingOf(
  person: { planId: string | null; billingDay: number | null; joinedOn: string },
  covers: Cover[],
  today: string,
  rules: BillingRules = DEFAULT_RULES,
): Billing {
  if (!person.planId) return { status: 'no_plan', nextDue: null, nextPeriod: null, daysLate: 0 };
  const covered = new Set<string>();
  let first: string | null = null;
  for (const c of covers) {
    for (let i = 0; i < c.months; i++) covered.add(addMonths(c.month, i));
    if (!first || c.month < first) first = c.month;
  }
  let nextPeriod = first ?? person.joinedOn.slice(0, 7);
  while (covered.has(nextPeriod)) nextPeriod = addMonths(nextPeriod, 1);

  const day = person.billingDay ?? Math.min(28, Number(person.joinedOn.slice(8, 10)));
  const nextDue = `${nextPeriod}-${String(day).padStart(2, '0')}`;
  const late = dayDiff(today, nextDue);
  const status: PaymentStatus =
    late > rules.inactiveAfterDays
      ? 'inactive'
      : late > rules.graceDays
        ? 'overdue'
        : late >= -rules.dueSoonDays
          ? 'pending'
          : 'paid';
  return { status, nextDue, nextPeriod, daysLate: Math.max(0, late) };
}
