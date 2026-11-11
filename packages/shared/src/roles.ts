/**
 * Roles a user can hold inside one gym. A user may hold several (an owner who also teaches is
 * `admin` + `instructor`), which is why the API checks "has any of" rather than "is exactly".
 * The platform superadmin is deliberately not here: it is a flag on the global account, not a
 * role inside a gym, so it can never be granted through gym-level user management.
 */
export const GYM_ROLES = ['admin', 'reception', 'instructor', 'member'] as const;
export type GymRole = (typeof GYM_ROLES)[number];

/** Roles that operate the gym, as opposed to students/guardians using their own data. */
export const STAFF_ROLES = [
  'admin',
  'reception',
  'instructor',
] as const satisfies readonly GymRole[];
