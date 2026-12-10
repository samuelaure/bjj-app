import type { Belt, MemberKind } from './members.js';

/**
 * The owner's one-screen summary: money this month, who is falling behind, how full the classes
 * are. Every figure is a plain count from the gym's own data — no thresholds or scores, because
 * the dropout rule is still an open design decision (brief §12).
 */
export type DashboardSummary = {
  /** Gym-local today, YYYY-MM-DD. */
  today: string;
  members: { total: number; adults: number; kids: number; withoutPlan: number };
  fees: {
    month: string;
    /** Sum of live payments made (paid on) this calendar month. */
    collectedCents: number;
    paid: number;
    /** Due within 7 days. */
    pending: number;
    pendingCents: number;
    /** Past their due date, unpaid. */
    overdue: number;
    overdueCents: number;
    /** More days late than the gym's inactive threshold. */
    inactive: number;
  };
  /** Report-a-payment submissions waiting for the desk. */
  reportsPending: number;
  attendance: {
    /** Check-ins over the last 30 days, today included. */
    last30Days: number;
    /** Four 7-day windows ending today, oldest first. `start` is the window's first day. */
    weeks: Array<{ start: string; count: number }>;
    /** Per class name over the last 30 days: average people per session held so far. */
    classes: Array<{ name: string; sessions: number; average: number }>;
  };
  /** Members not seen in the last 14 days, longest absence first. */
  inactive: Array<{
    personId: string;
    firstName: string;
    lastName: string;
    lastSeen: string | null;
  }>;
  /**
   * Up to five members with the most classes over the last 30 days, most first: the shortlist
   * for the next grading. A plain count — there are no promotion requirements in the data yet.
   */
  topAttendance: Array<{
    personId: string;
    firstName: string;
    lastName: string;
    kind: MemberKind;
    belt: Belt;
    stripes: number;
    classes: number;
  }>;
};
