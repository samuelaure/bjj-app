import { z } from 'zod';

/** "gym" or an instructor's user id. */
export const feedbackSchema = z.object({
  to: z.union([z.literal('gym'), z.uuid()]),
  body: z.string().trim().min(1).max(2000),
  /** Anonymous: no author kept anywhere, not even in the audit log. */
  anonymous: z.boolean(),
});
export type FeedbackInput = z.infer<typeof feedbackSchema>;

export type FeedbackRecipient = { id: string; name: string | null };

export type FeedbackItem = {
  id: string;
  /** "gym" for the gym's inbox, "me" when addressed to the reader personally. */
  to: 'gym' | 'me';
  body: string;
  /** Null when anonymous. */
  authorName: string | null;
  /** Date only, on purpose: no time is stored (see the feedback table). */
  createdOn: string;
  read: boolean;
};
