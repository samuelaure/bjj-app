import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  loginRequestSchema,
  passwordResetCompleteSchema,
  switchGymRequestSchema,
  type LoginRequest,
  type LoginResponse,
  type MeResponse,
  changePasswordSchema,
  ownMemberRecordSchema,
  viewAsMemberSchema,
  type ChangePassword,
} from '@bjj/shared';
import { loadConfig, SESSION_COOKIE } from '../config.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { AuthService, type IssuedSession } from './auth.service.js';
import type { AuthContext } from './auth.types.js';
import { Auth, Public } from './decorators.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  // Per IP. The real brute-force control is the per-account lockout in AuthService: the whole gym
  // shares one public IP, so a low IP limit would lock reception out while barely slowing an attacker.
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginRequestSchema)) body: LoginRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const { response, session } = await this.auth.login(body, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
    if (session) setSessionCookie(res, session);
    return response;
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Auth() auth: AuthContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logout(auth.sessionId);
    res.clearCookie(SESSION_COOKIE, cookieOptions());
  }

  @Get('me')
  me(@Auth() auth: AuthContext): Promise<MeResponse> {
    return this.auth.me(auth);
  }

  // No @Roles: in member view the effective role is 'member', and switching back must still work.
  // The service checks the account's real staff roles.
  @Post('view-as-member')
  @HttpCode(200)
  viewAsMember(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(viewAsMemberSchema)) body: { on: boolean },
  ): Promise<MeResponse> {
    return this.auth.setViewAsMember(auth, body.on);
  }

  @Post('member-record')
  @HttpCode(204)
  memberRecord(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(ownMemberRecordSchema)) body: { firstName: string; lastName: string },
  ) {
    return this.auth.createOwnMemberRecord(auth, body.firstName, body.lastName);
  }

  @Post('switch-gym')
  @HttpCode(200)
  async switchGym(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(switchGymRequestSchema)) body: { gymId: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MeResponse> {
    const { me, session } = await this.auth.switchGym(auth, body.gymId, req.get('user-agent'));
    setSessionCookie(res, session);
    return me;
  }

  @Post('password/change')
  @HttpCode(204)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  changePassword(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(changePasswordSchema)) body: ChangePassword,
  ) {
    return this.auth.changePassword(auth, body.current, body.password);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('password/complete')
  @HttpCode(204)
  async completePassword(
    @Body(new ZodPipe(passwordResetCompleteSchema)) body: { token: string; password: string },
  ): Promise<void> {
    await this.auth.completePasswordLink(body.token, body.password);
  }
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: loadConfig().COOKIE_SECURE,
    // Lax, not Strict: Strict drops the cookie when the installed PWA is opened from a link
    // (e.g. a Telegram notification in Release 3), which would show a logged-out screen.
    // CSRF is covered by the Origin check in main.ts, not by SameSite alone.
    sameSite: 'lax' as const,
    path: '/',
  };
}

function setSessionCookie(res: Response, session: IssuedSession): void {
  res.cookie(SESSION_COOKIE, session.token, { ...cookieOptions(), expires: session.expiresAt });
}
