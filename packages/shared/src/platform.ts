import { z } from 'zod';
import { emailSchema } from './auth.js';

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .min(2)
  .max(48);

export const createGymRequestSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  timezone: z.string().default('Europe/Madrid'),
  locale: z.string().default('es'),
  contactEmail: emailSchema.optional(),
  admin: z.object({
    email: emailSchema,
    displayName: z.string().trim().min(1).max(120),
  }),
});
export type CreateGymRequest = z.infer<typeof createGymRequestSchema>;

export const createGymResponseSchema = z.object({
  gym: z.object({ id: z.uuid(), slug: z.string(), name: z.string() }),
  // One-time link for the new admin to set their password. Shown once to the platform admin; the
  // DB only keeps its hash. Stands in for email until a transactional provider exists (Release 3).
  // Null when the account already existed with a password (same person in another gym).
  adminSetupUrl: z.string().nullable(),
});
export type CreateGymResponse = z.infer<typeof createGymResponseSchema>;
