import type { GymRole } from '@bjj/shared';

/** Who is calling, resolved from the session cookie by AuthGuard. */
export interface AuthContext {
  sessionId: string;
  userId: string;
  /** Null only for a platform admin session that is not inside any gym. */
  gymId: string | null;
  /** Effective roles: ['member'] while the session is in "view as member". */
  roles: GymRole[];
  /** The account's staff roles in this gym, whatever the view (to switch back). */
  staffRoles: GymRole[];
  viewingAsMember: boolean;
  isPlatformAdmin: boolean;
}

// Global Express namespace rather than `declare module 'express-serve-static-core'`: pnpm does
// not hoist that transitive package, so the module augmentation cannot resolve it.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
