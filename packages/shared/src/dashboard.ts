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
    expectedCents: number;
    collectedCents: number;
    paid: number;
    pending: number;
    pendingCents: number;
  };
  /** Members with a plan who never paid the previous month (they had joined by then). */
  previousMonth: { month: string; pending: number; pendingCents: number };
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
};
