import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { GymRole } from '@bjj/shared';
import type { AuthContext } from './auth.types.js';

export const IS_PUBLIC = 'auth:public';
export const REQUIRED_ROLES = 'auth:roles';
export const PLATFORM_ADMIN = 'auth:platform-admin';

/** Skips authentication. Every route is authenticated unless it says otherwise. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Caller must hold at least one of these roles in the session's gym. */
export const Roles = (...roles: GymRole[]) => SetMetadata(REQUIRED_ROLES, roles);

/** Platform superadmin only (Samuel). Not a gym role, see GYM_ROLES. */
export const PlatformAdminOnly = () => SetMetadata(PLATFORM_ADMIN, true);

export const Auth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => {
  const auth = ctx.switchToHttp().getRequest<Request>().auth;
  if (!auth) throw new Error('@Auth() used on a route without authentication');
  return auth;
});
