/**
 * Admin finance panel. Every figure is computed from the gym's own records; where history is
 * short the panel says the figure is an estimate and how it was computed (the UI explains each in
 * one line). No shop or event income until those exist.
 */
export type FinanceSummary = {
  today: string;
  month: string;
  /** Active memberships (not paused, not inactive, not left), each fee normalised to a month. */
  expectedMonthlyCents: number;
  /** Live payments made (paid on) this calendar month, all concepts. */
  collectedCents: number;
  collectedMembershipCents: number;
  pending: { count: number; cents: number };
  overdue: { count: number; cents: number };
  /** Share of past due dates paid late or never, over up to the last 6 months with data. */
  lateRate: number;
  unpaidRate: number;
  monthsOfData: number;
  /** expected × (1 − unpaidRate). */
  adjustedExpectedCents: number;
  activeMembers: number;
  avgPerMemberCents: number;
  byPlan: Array<{ name: string; members: number; monthlyCents: number }>;
  byMethod: Array<{ name: string; cents: number; count: number }>;
  joinsThisMonth: number;
  leavesThisMonth: number;
  /** leaves this month ÷ members at the start of the month. */
  churnRate: number;
  projection: Array<{
    month: string;
    membershipCents: number;
    insuranceCents: number;
    registrationCents: number;
    totalCents: number;
  }>;
  /** True when fewer than 3 months of history back the rates. */
  estimate: boolean;
};
