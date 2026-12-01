import type { PaymentStatus } from '@bjj/shared';

/** Days before the due date from which a member shows as "pending" rather than "paid". */
export const DUE_SOON_DAYS = 7;

export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

const dayDiff = (a: string, b: string) =>
  Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);

export type Billing = {
  status: PaymentStatus;
  /** YYYY-MM-DD the first unpaid period falls due. */
  nextDue: string | null;
  /** YYYY-MM: the month the next payment will cover first. */
  nextPeriod: string | null;
};

/**
 * Each member has their own billing day; a payment covers `monthsCovered` months from `period`.
 * The next period is the month after the last one covered (or the joining month if none was ever
 * paid), and it falls due on the billing day of that month. Payments are passed live only.
 *
 * The 7-day "pending" window and "overdue the day after the due date" (no grace days) are demo
 * defaults chosen 2026-12-01 — fee rules are a brief §12 decision still to confirm with the gym.
 */
export function billingOf(
  person: { planId: string | null; billingDay: number | null; joinedOn: string },
  payments: Array<{ month: string; monthsCovered: number }>,
  today: string,
): Billing {
  if (!person.planId) return { status: 'no_plan', nextDue: null, nextPeriod: null };
  let paidThrough: string | null = null;
  for (const p of payments) {
    const last = addMonths(p.month, p.monthsCovered - 1);
    if (!paidThrough || last > paidThrough) paidThrough = last;
  }
  const nextPeriod = paidThrough ? addMonths(paidThrough, 1) : person.joinedOn.slice(0, 7);
  const day = person.billingDay ?? Math.min(28, Number(person.joinedOn.slice(8, 10)));
  const nextDue = `${nextPeriod}-${String(day).padStart(2, '0')}`;
  const daysLeft = dayDiff(nextDue, today);
  const status: PaymentStatus =
    daysLeft < 0 ? 'overdue' : daysLeft <= DUE_SOON_DAYS ? 'pending' : 'paid';
  return { status, nextDue, nextPeriod };
}
