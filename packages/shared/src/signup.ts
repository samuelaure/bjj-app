import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));
const person = z.object({
  firstName: text(80),
  lastName: text(120),
  birthDate: z
    .union([z.literal(''), z.iso.date()])
    .optional()
    .transform((v) => (v ? v : null)),
});

/** Public sign-up: an adult for themself, or a guardian for one or more kids. */
export const signupSchema = z
  .object({
    as: z.enum(['adult', 'guardian']),
    firstName: text(80),
    lastName: text(120),
    email: z.email().trim().toLowerCase().max(254),
    phone: text(30),
    birthDate: z
      .union([z.literal(''), z.iso.date()])
      .optional()
      .transform((v) => (v ? v : null)),
    kids: z.array(person).max(6).optional().default([]),
    planId: z.uuid().nullable().optional().default(null),
    wantsTrial: z.boolean().optional().default(false),
    message: optional(500),
    /** The conditions shown, when the gym has approved ones: the box must be ticked. */
    termsDocumentId: z.uuid().nullable().optional().default(null),
    acceptedTerms: z.boolean().optional().default(false),
    /** Honeypot: a field people never see. Anything in it means a bot. */
    website: z.string().max(200).optional().default(''),
  })
  .superRefine((s, ctx) => {
    if (s.as === 'guardian' && s.kids.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['kids'], message: 'kid_required' });
    }
  });
export type SignupInput = z.input<typeof signupSchema>;

export type PublicGym = {
  name: string;
  plans: Array<{ id: string; name: string; feeCents: number; periodMonths: number }>;
  /** The approved general conditions, when any (shown and must be accepted). */
  terms: { id: string; title: string; body: string; version: number } | null;
};

export type SignupRow = {
  id: string;
  status: 'pending' | 'approved' | 'discarded';
  as: 'adult' | 'guardian';
  name: string;
  email: string | null;
  phone: string | null;
  kids: string[];
  planName: string | null;
  wantsTrial: boolean;
  message: string | null;
  acceptedTermsVersion: number | null;
  createdAt: string;
};

export const discardSignupSchema = z.object({ note: z.string().trim().min(1).max(200) });
