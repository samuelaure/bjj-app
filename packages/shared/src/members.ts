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

export const paymentStatusSchema = z.enum(['paid', 'pending', 'no_plan']);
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
  guardian: Guardian | null;
  /** For the current month in the gym's time zone. */
  paymentStatus: PaymentStatus;
};

export type Plan = {
  id: string;
  name: string;
  monthlyFeeCents: number;
};
