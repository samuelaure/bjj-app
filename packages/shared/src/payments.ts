import { z } from 'zod';
import { monthSchema } from './classes.js';
import type {
  Belt,
  ExtraCharges,
  MemberKind,
  PaymentMethod,
  PaymentStatus,
  Plan,
} from './members.js';
import type { PlanChangeRow } from './plan-changes.js';

/**
 * The desk records what was paid and how; the server decides which period it covers (the first
 * unpaid one, for the plan's length), so two people at the desk can't book different months.
 */
export const PAYMENT_CONCEPTS = [
  'membership',
  'insurance',
  'registration',
  'event',
  'shop',
  'other',
] as const;
export type PaymentConcept = (typeof PAYMENT_CONCEPTS)[number];

export const recordPaymentSchema = z.object({
  personId: z.uuid(),
  methodId: z.uuid(),
  amountCents: z.number().int().min(0).max(1_000_000),
  /** What is paid. Only "membership" covers periods; the rest are one-off charges. */
  concept: z.enum(PAYMENT_CONCEPTS).optional().default('membership'),
  /** Membership only: how many plan periods this payment covers, from the next unpaid one. */
  periods: z.number().int().min(1).max(12).optional().default(1),
});
export type RecordPayment = z.input<typeof recordPaymentSchema>;

/** Restart billing today; the unpaid months before are recorded as "not charged". */
export const reactivateSchema = z.object({ reason: z.string().trim().min(1).max(200) });
/** Freeze a membership for whole months: they owe nothing. */
export const pauseSchema = z.object({
  from: monthSchema,
  months: z.number().int().min(1).max(12),
  reason: z.string().trim().min(1).max(200),
});
export type PauseInput = z.infer<typeof pauseSchema>;

export const voidPaymentSchema = z.object({ reason: z.string().trim().min(1).max(200) });

export type PaymentRow = {
  id: string;
  /**
   * payment; or a "not charged" waiver / pause, or the "up to date per the notebook" opening of an
   * imported member (amount 0, never counts as paid money).
   */
  kind: 'payment' | 'waiver' | 'pause' | 'opening';
  concept: PaymentConcept;
  /** Why it was not charged / paused. */
  reason: string | null;
  /** YYYY-MM: first month covered. */
  month: string;
  monthsCovered: number;
  amountCents: number;
  paidOn: string;
  methodName: string | null;
  voided: boolean;
  voidReason: string | null;
};

export type DeskEntry = {
  personId: string;
  firstName: string;
  lastName: string;
  kind: MemberKind;
  belt: Belt;
  stripes: number;
  planName: string | null;
  feeCents: number | null;
  periodMonths: number | null;
  status: PaymentStatus;
  nextDue: string | null;
  daysLate: number;
  lastPayment: PaymentRow | null;
  isDemo: boolean;
};

export type DeskStatus = { today: string; entries: DeskEntry[] };

export const REPORT_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const reportPaymentSchema = z.object({
  personId: z.uuid(),
  methodId: z.uuid(),
  amountCents: z.coerce.number().int().min(1).max(1_000_000),
  note: z
    .string()
    .trim()
    .max(300)
    .optional()
    .transform((v) => (v ? v : null)),
});

export const rejectReportSchema = z.object({ reason: z.string().trim().min(1).max(200) });

export type ReportRow = {
  id: string;
  personId: string;
  personName: string;
  methodName: string;
  amountCents: number;
  note: string | null;
  fileName: string | null;
  fileType: string | null;
  status: ReportStatus;
  reviewNote: string | null;
  createdAt: string;
};

/** What a member (or a guardian, for each kid) sees in the portal. */
export type PortalPerson = {
  personId: string;
  firstName: string;
  lastName: string;
  belt: Belt | null;
  stripes: number;
  /** Personal QR content, shown so the instructor can scan it. */
  checkinToken: string;
  planName: string | null;
  feeCents: number | null;
  periodMonths: number | null;
  status: PaymentStatus;
  nextDue: string | null;
  extras: ExtraCharges;
  planId: string | null;
  /** The open plan-change request, if any. */
  planChange: PlanChangeRow | null;
  payments: PaymentRow[];
  reports: ReportRow[];
};
export type PortalView = {
  gymName: string;
  people: PortalPerson[];
  /** Active plans a member can ask to move to. */
  plans: Array<Pick<Plan, 'id' | 'name' | 'feeCents' | 'periodMonths' | 'minCommitmentMonths'>>;
  /** Active methods with the details a member needs to pay (phone, IBAN…). */
  methods: Array<Pick<PaymentMethod, 'id' | 'name' | 'kind' | 'details'>>;
};
