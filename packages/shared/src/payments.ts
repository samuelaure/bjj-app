import { z } from 'zod';
import { monthSchema } from './classes.js';
import type { MemberKind, PaymentStatus } from './members.js';

export const recordPaymentSchema = z.object({
  personId: z.uuid(),
  /** YYYY-MM: the month the payment covers. */
  month: monthSchema,
  amountCents: z.number().int().min(0).max(1_000_000),
});
export type RecordPayment = z.infer<typeof recordPaymentSchema>;

export const voidPaymentSchema = z.object({ reason: z.string().trim().min(1).max(200) });

export type PaymentRow = {
  id: string;
  month: string;
  amountCents: number;
  paidOn: string;
};

export type MonthStatusEntry = {
  personId: string;
  firstName: string;
  lastName: string;
  kind: MemberKind;
  planName: string | null;
  monthlyFeeCents: number | null;
  status: PaymentStatus;
  payment: PaymentRow | null;
};

export type MonthStatus = {
  month: string;
  /** True when `month` is the gym's current month. */
  isCurrent: boolean;
  entries: MonthStatusEntry[];
};
