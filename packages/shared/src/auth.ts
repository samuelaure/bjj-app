import { z } from 'zod';
import { GYM_ROLES } from './roles.js';

export const emailSchema = z.email().trim().toLowerCase().max(254);

// 12 minimum, 128 maximum: the cap bounds argon2 work per request so a huge "password" can't be
// used to burn CPU; the floor follows current NIST guidance of length over composition rules.
export const passwordSchema = z.string().min(12).max(128);

export const loginRequestSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
  gymId: z.uuid().optional(),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const gymSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  roles: z.array(z.enum(GYM_ROLES)),
});
export type GymSummary = z.infer<typeof gymSummarySchema>;

export const meResponseSchema = z.object({
  user: z.object({
    id: z.uuid(),
    email: z.string(),
    displayName: z.string(),
    isPlatformAdmin: z.boolean(),
  }),
  gym: gymSummarySchema.nullable(),
  gyms: z.array(gymSummarySchema),
  /** This session acts as the account's own member record ("view as member"). */
  viewingAsMember: z.boolean(),
  /** Staff who can switch to member view (have, or may create, a member record). */
  staff: z.boolean(),
  hasMemberRecord: z.boolean(),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

/**
 * Login either completes (a session bound to one gym, or to no gym for a platform admin with no
 * memberships) or asks the client to pick a gym when the account belongs to several.
 */
export const loginResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), me: meResponseSchema }),
  z.object({ status: z.literal('choose_gym'), gyms: z.array(gymSummarySchema) }),
]);
export type LoginResponse = z.infer<typeof loginResponseSchema>;

export const passwordResetCompleteSchema = z.object({
  token: z.string().min(32).max(128),
  password: passwordSchema,
});

export const switchGymRequestSchema = z.object({ gymId: z.uuid() });

export const viewAsMemberSchema = z.object({ on: z.boolean() });
/** A staff account creating its own member record (to train and use the member view). */
export const ownMemberRecordSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(120),
});

export const STAFF_ASSIGNABLE_ROLES = ['admin', 'reception', 'instructor'] as const;

export const staffMemberSchema = z.object({
  userId: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  roles: z.array(z.enum(GYM_ROLES)),
  hasPassword: z.boolean(),
});
export type StaffMember = z.infer<typeof staffMemberSchema>;

export const createStaffRequestSchema = z.object({
  email: emailSchema,
  displayName: z.string().trim().min(1).max(120),
  roles: z.array(z.enum(STAFF_ASSIGNABLE_ROLES)).min(1),
});
export type CreateStaffRequest = z.infer<typeof createStaffRequestSchema>;

export const updateStaffRolesRequestSchema = z.object({
  roles: z.array(z.enum(STAFF_ASSIGNABLE_ROLES)),
});

/** Edit a staff member: name and roles. An empty role list is the logical "leave the team". */
export const updateStaffRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(120),
  roles: z.array(z.enum(STAFF_ASSIGNABLE_ROLES)),
});
export type UpdateStaffRequest = z.infer<typeof updateStaffRequestSchema>;

export const changePasswordSchema = z.object({
  current: z.string().min(1).max(128),
  password: passwordSchema,
});
export type ChangePassword = z.infer<typeof changePasswordSchema>;

export const passwordLinkResponseSchema = z.object({ url: z.string().nullable() });
export type PasswordLinkResponse = z.infer<typeof passwordLinkResponseSchema>;

/** Error body every API error uses. `code` is an i18n key on the client (errors.<code>). */
export type ApiErrorBody = { error: { code: string; issues?: unknown } };
