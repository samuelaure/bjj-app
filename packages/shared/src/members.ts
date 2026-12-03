import { z } from 'zod';

export const MEMBER_KINDS = ['adult', 'kid'] as const;
export type MemberKind = (typeof MEMBER_KINDS)[number];

// Demo decision (docs/plan-demo.md): IBJJF belts without the white/black-band kids' variants.
// The order is the progression order; the database enforces the same split per kind.
export const ADULT_BELTS = ['white', 'blue', 'purple', 'brown', 'black'] as const;
export const KID_BELTS = ['white', 'grey', 'yellow', 'orange', 'green'] as const;
export const BELTS = [
  'white',
  'grey',
  'yellow',
  'orange',
  'green',
  'blue',
  'purple',
  'brown',
  'black',
] as const;
export type Belt = (typeof BELTS)[number];
export const MAX_STRIPES = 4;

export const beltsFor = (kind: MemberKind): readonly Belt[] =>
  kind === 'kid' ? KID_BELTS : ADULT_BELTS;

// Empty form fields arrive as '' — store them as absent, not as empty strings.
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

const optionalEmail = z
  .union([z.literal(''), z.email().trim().toLowerCase().max(254)])
  .nullable()
  .optional()
  .transform((v) => (v ? v : null));

const isoDate = z.iso.date();

export const guardianInputSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(120),
  phone: optionalText(30),
  email: optionalEmail,
});
export type GuardianInput = z.infer<typeof guardianInputSchema>;

/**
 * Create and update share one shape: the form always sends the whole member. A kid must come
 * with a guardian; an adult must not. Belt must belong to the kind's progression.
 */
export const memberInputSchema = z
  .object({
    kind: z.enum(MEMBER_KINDS),
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(120),
    phone: optionalText(30),
    email: optionalEmail,
    birthDate: z
      .union([z.literal(''), isoDate])
      .nullable()
      .optional()
      .transform((v) => (v ? v : null)),
    belt: z.enum(BELTS),
    stripes: z.number().int().min(0).max(MAX_STRIPES),
    planId: z.uuid().nullable(),
    /** Day of the month the fee falls due, 1–28 (29–31 don't exist every month). */
    billingDay: z
      .number()
      .int()
      .min(1)
      .max(28)
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    guardian: guardianInputSchema.nullable(),
  })
  .superRefine((m, ctx) => {
    if (!beltsFor(m.kind).includes(m.belt)) {
      ctx.addIssue({ code: 'custom', path: ['belt'], message: 'belt_not_for_kind' });
    }
    if (m.kind === 'kid' && !m.guardian) {
      ctx.addIssue({ code: 'custom', path: ['guardian'], message: 'guardian_required' });
    }
  });
export type MemberInput = z.input<typeof memberInputSchema>;
export type MemberInputParsed = z.output<typeof memberInputSchema>;

/**
 * paid: covered until the next due date, which is more than 7 days away. pending: falls due
 * within 7 days (or today). overdue: the due date has passed unpaid. no_plan: nothing to owe.
 */
export const paymentStatusSchema = z.enum(['paid', 'pending', 'overdue', 'inactive', 'no_plan']);
export type PaymentStatus = z.infer<typeof paymentStatusSchema>;

export type Guardian = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
};

export type Member = {
  id: string;
  kind: MemberKind;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  birthDate: string | null;
  belt: Belt;
  stripes: number;
  planId: string | null;
  planName: string | null;
  joinedOn: string;
  billingDay: number | null;
  guardian: Guardian | null;
  paymentStatus: PaymentStatus;
  /** YYYY-MM-DD the next unpaid period falls due; null without a plan. */
  nextDue: string | null;
  /** Days past the due date (0 when not late). */
  daysLate: number;
  archived: boolean;
  isDemo: boolean;
  /** Whether a portal login is linked (to the member, or for a kid to the guardian). */
  hasPortal: boolean;
  /** What the member's personal QR encodes (printable card for kids). */
  checkinToken: string;
  extras: ExtraCharges;
  /** End of the current plan's minimum stay, when it has one and it has not ended. */
  commitmentEndsOn: string | null;
  /**
   * Membership state for the actions offered (a state machine, not fixed buttons): active,
   * paused (a pause covers this month), overdue, inactive, left (archived), no_plan.
   */
  membershipState: MembershipState;
  /** Current or upcoming pause: first and last month (YYYY-MM). */
  pause: { from: string; until: string } | null;
};

export type MembershipState = 'active' | 'paused' | 'overdue' | 'inactive' | 'left' | 'no_plan';

/** One line of a member's history: every membership transition and record change. */
export type MemberEvent = {
  at: string;
  action: string;
  actorName: string | null;
  /** Free text from the action (a reason), when there is one. */
  detail: string | null;
};

export const PLAN_PERIODS = [1, 3, 6, 12] as const;

export type Plan = {
  id: string;
  name: string;
  /** Price of one whole period, not per month. */
  feeCents: number;
  periodMonths: number;
  /** Optional weekly allowance; stored, not enforced yet. */
  classesPerWeek: number | null;
  /** Minimum stay in months ("permanencia"); 0 = none. */
  minCommitmentMonths: number;
  active: boolean;
};

/**
 * One-off and yearly charges next to the membership. Insurance renews every year on the joining
 * anniversary; registration is paid once. "none" when the gym has not set an amount.
 */
export type ExtraCharges = {
  insurance: { status: 'paid' | 'due' | 'none'; renewsOn: string | null };
  registration: 'paid' | 'due' | 'none';
};

export const planInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  feeCents: z.number().int().min(0).max(1_000_000),
  periodMonths: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
  classesPerWeek: z.number().int().min(1).max(14).nullable().optional().default(null),
  minCommitmentMonths: z.number().int().min(0).max(24).optional().default(0),
  active: z.boolean().optional().default(true),
});
export type PlanInput = z.input<typeof planInputSchema>;

export const PAYMENT_METHOD_KINDS = ['cash', 'bizum', 'transfer', 'other'] as const;
export type PaymentMethodKind = (typeof PAYMENT_METHOD_KINDS)[number];

const detail = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

/** What a member needs to pay with a method. Which fields apply depends on the kind. */
export const methodDetailsSchema = z.object({
  phone: detail(30),
  iban: detail(42),
  holder: detail(120),
  reference: detail(120),
  contact: detail(120),
  extra: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(40),
        value: z.string().trim().min(1).max(200),
      }),
    )
    .max(5)
    .optional()
    .default([]),
});
export type MethodDetails = Partial<z.output<typeof methodDetailsSchema>>;

export type PaymentMethod = {
  id: string;
  name: string;
  kind: PaymentMethodKind;
  details: MethodDetails;
  active: boolean;
};
export const paymentMethodInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  kind: z.enum(PAYMENT_METHOD_KINDS).optional().default('other'),
  details: methodDetailsSchema.prefault({}),
  active: z.boolean().optional().default(true),
});
export type PaymentMethodInput = z.input<typeof paymentMethodInputSchema>;

/** Values the gym enters itself (never in the repository): its name and the yearly insurance. */
export type GymSettings = {
  name: string;
  insuranceCents: number | null;
  registrationCents: number | null;
  /** Days after the due date before "pending" turns "overdue". */
  graceDays: number;
  /** Days before the due date from which a member shows as "pending". */
  dueSoonDays: number;
  /** Days past due after which a member is "inactive". */
  inactiveAfterDays: number;
};
export const gymSettingsSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    insuranceCents: z.number().int().min(0).max(1_000_000).nullable(),
    registrationCents: z.number().int().min(0).max(1_000_000).nullable(),
    graceDays: z.number().int().min(0).max(60),
    dueSoonDays: z.number().int().min(0).max(60),
    inactiveAfterDays: z.number().int().min(1).max(365),
  })
  .refine((g) => g.inactiveAfterDays > g.graceDays, { path: ['inactiveAfterDays'] });

/** A member (or guardian) editing their own contact details from the portal. */
export const profileSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(120),
  email: z.email().trim().toLowerCase().max(254),
  phone: optionalText(30),
});
export type ProfileInput = z.input<typeof profileSchema>;
export type Profile = {
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
};

export const portalAccessSchema = z.object({ email: z.email().trim().toLowerCase().max(254) });
