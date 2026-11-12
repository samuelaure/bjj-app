import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { GymRole } from '@bjj/shared';
import { SESSION_COOKIE } from '../config.js';
import { forbidden, unauthorized } from '../common/errors.js';
import { AuthService } from './auth.service.js';
import { IS_PUBLIC, PLATFORM_ADMIN, REQUIRED_ROLES } from './decorators.js';

/**
 * Global guard: deny by default. A route is reachable without a session only if marked @Public(),
 * and role checks happen here, on the server, for every request — hiding a button in the UI is
 * never the control.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token !== 'string' || token.length === 0) throw unauthorized();

    const auth = await this.auth.resolveSession(token);
    if (!auth) throw unauthorized();
    req.auth = auth;

    if (this.reflector.getAllAndOverride<boolean>(PLATFORM_ADMIN, targets)) {
      if (!auth.isPlatformAdmin) throw forbidden();
      return true;
    }

    const required = this.reflector.getAllAndOverride<GymRole[] | undefined>(
      REQUIRED_ROLES,
      targets,
    );
    if (required?.length) {
      if (!auth.gymId || !required.some((r) => auth.roles.includes(r))) throw forbidden();
    }
    return true;
  }
}
