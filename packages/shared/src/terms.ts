import { z } from 'zod';

/** A version of the general conditions (planId null) or of one plan's conditions. */
export type TermsDoc = {
  id: string;
  planId: string | null;
  planName: string | null;
  version: number;
  title: string;
  body: string;
  /** draft = pending legal review (never asked for); approved = members must accept it. */
  status: 'draft' | 'approved';
  createdAt: string;
  approvedAt: string | null;
  acceptances: number;
};

export const termsInputSchema = z.object({
  planId: z.uuid().nullable(),
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(50_000),
});
export type TermsInput = z.infer<typeof termsInputSchema>;

/** The admin confirms the text was reviewed and approved (by the gym's lawyer). */
export const approveTermsSchema = z.object({ confirm: z.literal(true) });

/** A text the portal account still has to accept, for itself or for a minor in its care. */
export type PendingTerms = {
  documentId: string;
  personId: string;
  personName: string;
  forMinor: boolean;
  version: number;
  title: string;
  body: string;
};

export const acceptTermsSchema = z.object({
  documentId: z.uuid(),
  personId: z.uuid(),
  /** The "I have read and accept" box; the API refuses anything else. */
  accepted: z.literal(true),
});
export type AcceptTerms = z.infer<typeof acceptTermsSchema>;
