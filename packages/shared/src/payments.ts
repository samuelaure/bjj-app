import { z } from 'zod';
import type { Belt, MemberKind, PaymentMethod, PaymentStatus } from './members.js';

/**
 * The desk records what was paid and how; the server decides which period it covers (the first
 * unpaid one, for the plan's length), so two people at the desk can't book different months.
 */
export const recordPaymentSchema = z.object({
  personId: z.uuid(),
  methodId: z.uuid(),
  amountCents: z.number().int().min(0).max(1_000_000),
});
export type RecordPayment = z.infer<typeof recordPaymentSchema>;

export const voidPaymentSchema = z.object({ reason: z.string().trim().min(1).max(200) });

export type PaymentRow = {
  id: string;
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
  planName: string | null;
  feeCents: number | null;
  periodMonths: number | null;
  status: PaymentStatus;
  nextDue: string | null;
  payments: PaymentRow[];
  reports: ReportRow[];
};
export type PortalView = {
  gymName: string;
  people: PortalPerson[];
  /** Active methods with the details a member needs to pay (phone, IBAN…). */
  methods: Array<Pick<PaymentMethod, 'id' | 'name' | 'kind' | 'details'>>;
};
