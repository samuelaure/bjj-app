import { HttpStatus, Injectable } from '@nestjs/common';
import type { GymRole, GymSummary, LoginResponse, MeResponse } from '@bjj/shared';
import { loadConfig } from '../config.js';
import { ApiError, forbidden, unauthorized } from '../common/errors.js';
import { DbService, type Tx } from '../db/db.service.js';
import { PrismaService } from '../db/prisma.service.js';
import type { AuthContext } from './auth.types.js';
import { dummyPasswordHash, hashPassword, hashToken, newToken, verifyPassword } from './crypto.js';

const SESSION_DAYS = 30;
// Reception tablets stay logged in for weeks; extend a session that is used, but only write when
// it is past half-life rather than on every request.
const SESSION_REFRESH_BELOW_DAYS = 15;
const LOCKOUT_FAILURES = 5;
const LOCKOUT_WINDOW_MIN = 15;
const PASSWORD_LINK_HOURS = 72;
const DAY_MS = 86_400_000;

interface LoginAccountRow {
  id: string;
  password_hash: string | null;
  status: 'active' | 'disabled';
  is_platform_admin: boolean;
}

export interface IssuedSession {
  token: string;
  expiresAt: Date;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly db: DbService,
  ) {}

  async login(
    input: { email: string; password: string; gymId?: string | undefined },
    meta: { ip: string | undefined; userAgent: string | undefined },
  ): Promise<{ response: LoginResponse; session?: IssuedSession }> {
    const { email, password } = input;

    if (await this.isLockedOut(email)) {
      throw new ApiError(HttpStatus.TOO_MANY_REQUESTS, 'auth.locked');
    }

    const [account] = await this.prisma.$queryRaw<LoginAccountRow[]>`
      SELECT * FROM app_find_login_account(${email})`;
    const passwordOk = account?.password_hash
      ? await verifyPassword(account.password_hash, password)
      : (await verifyPassword(await dummyPasswordHash(), password), false);

    if (!account || !passwordOk || account.status !== 'active') {
      await this.prisma.loginAttempt.create({
        data: { email, ip: meta.ip ?? null, succeeded: false },
      });
      throw unauthorized('auth.invalid_credentials');
    }
    await this.prisma.loginAttempt.create({
      data: { email, ip: meta.ip ?? null, succeeded: true },
    });

    const gyms = await this.listGyms(account.id);
    let gymId: string | null;
    if (input.gymId) {
      if (!gyms.some((g) => g.id === input.gymId)) throw forbidden('auth.not_in_gym');
      gymId = input.gymId;
    } else if (gyms.length === 1) {
      gymId = gyms[0]!.id;
    } else if (gyms.length > 1) {
      return { response: { status: 'choose_gym', gyms } };
    } else if (account.is_platform_admin) {
      gymId = null;
    } else {
      throw forbidden('auth.no_gym');
    }

    const session = await this.createSession(account.id, gymId, meta.userAgent);
    await this.db.run({ userId: account.id, gymId }, (tx) =>
      tx.userAccount.update({ where: { id: account.id }, data: { lastLoginAt: new Date() } }),
    );
    const me = await this.me({
      userId: account.id,
      gymId,
      isPlatformAdmin: account.is_platform_admin,
    });
    return { response: { status: 'ok', me }, session };
  }

  /**
   * Called by AuthGuard on every authenticated request. Returns null for anything invalid —
   * unknown, expired or revoked token, disabled account, suspended gym, or a gym the user no
   * longer has any role in — so the guard has a single "not authenticated" path.
   */
  async resolveSession(token: string): Promise<AuthContext | null> {
    const session = await this.prisma.authSession.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    const now = Date.now();
    if (!session || session.revokedAt || session.expiresAt.getTime() <= now) return null;

    const resolved = await this.db.run(
      { userId: session.userId, gymId: session.gymId },
      async (tx) => {
        const user = await tx.userAccount.findUnique({ where: { id: session.userId } });
        if (!user || user.status !== 'active') return null;
        let roles: GymRole[] = [];
        if (session.gymId) {
          const gym = await tx.gym.findUnique({ where: { id: session.gymId } });
          if (!gym || gym.status !== 'active') return null;
          const rows = await tx.gymRoleAssignment.findMany({
            where: { userId: session.userId, gymId: session.gymId },
          });
          roles = rows.map((r) => r.role);
          // Every role removed (e.g. staff member let go): the session dies with them.
          if (roles.length === 0) return null;
        } else if (!user.isPlatformAdmin) {
          return null;
        }
        return { roles, isPlatformAdmin: user.isPlatformAdmin };
      },
    );
    if (!resolved) return null;

    if (session.expiresAt.getTime() - now < SESSION_REFRESH_BELOW_DAYS * DAY_MS) {
      await this.prisma.authSession.update({
        where: { id: session.id },
        data: { expiresAt: new Date(now + SESSION_DAYS * DAY_MS) },
      });
    }

    return {
      sessionId: session.id,
      userId: session.userId,
      gymId: session.gymId,
      ...resolved,
    };
  }

  async logout(sessionId: string): Promise<void> {
    await this.prisma.authSession.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
    });
  }

  async switchGym(auth: AuthContext, gymId: string, userAgent: string | undefined) {
    const gyms = await this.listGyms(auth.userId);
    if (!gyms.some((g) => g.id === gymId)) throw forbidden('auth.not_in_gym');
    await this.logout(auth.sessionId);
    const session = await this.createSession(auth.userId, gymId, userAgent);
    const me = await this.me({ userId: auth.userId, gymId, isPlatformAdmin: auth.isPlatformAdmin });
    return { me, session };
  }

  async me(ctx: {
    userId: string;
    gymId: string | null;
    isPlatformAdmin: boolean;
  }): Promise<MeResponse> {
    const gyms = await this.listGyms(ctx.userId);
    // gymId null: reading one's own account needs no gym (self policy). Asking for ctx.gymId here
    // broke switch-gym, which builds `me` for the new gym while the request's transaction still
    // carries the old one.
    const user = await this.db.join({ userId: ctx.userId, gymId: null }, (tx) =>
      tx.userAccount.findUniqueOrThrow({ where: { id: ctx.userId } }),
    );
    return {
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        isPlatformAdmin: user.isPlatformAdmin,
      },
      gym: gyms.find((g) => g.id === ctx.gymId) ?? null,
      gyms,
    };
  }

  /**
   * Issues a one-time link to set a password, inside the caller's transaction. Returns null when
   * the database says this gym may not (see app_can_issue_password_link: shared accounts and
   * platform admins). Platform-level callers (CLI) pass skipGymCheck — they run without a gym.
   */
  async issuePasswordLink(tx: Tx, userId: string, opts: { skipGymCheck?: boolean } = {}) {
    if (!opts.skipGymCheck) {
      const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`
        SELECT app_can_issue_password_link(${userId}::uuid) AS allowed`;
      if (!row?.allowed) return null;
    }
    // A new link invalidates older unused ones, so only the most recent link handed out works.
    await tx.passwordToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    const token = newToken();
    await tx.passwordToken.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + PASSWORD_LINK_HOURS * 3_600_000),
      },
    });
    return `${loadConfig().APP_ORIGIN}/set-password?token=${token}`;
  }

  async completePasswordLink(token: string, password: string): Promise<void> {
    const record = await this.prisma.passwordToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'auth.invalid_link');
    }
    const passwordHash = await hashPassword(password);
    await this.db.run({ userId: record.userId, gymId: null }, async (tx) => {
      // Conditional update so two concurrent uses of the same link cannot both succeed.
      const used = await tx.passwordToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (used.count !== 1) throw new ApiError(HttpStatus.BAD_REQUEST, 'auth.invalid_link');
      await tx.userAccount.update({ where: { id: record.userId }, data: { passwordHash } });
      // A password (re)set logs out every existing session — the point of a reset is often that
      // someone else might be logged in.
      await tx.authSession.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
  }

  /**
   * Change one's own password knowing the current one. Other sessions are logged out (same
   * reasoning as a reset); the one making the change stays logged in.
   */
  async changePassword(auth: AuthContext, current: string, password: string): Promise<void> {
    // Runs inside the request's DB context, which already carries app.user_id = this account, so
    // the self RLS policy makes the row visible and writable.
    const tx = this.db.tx;
    const account = await tx.userAccount.findUniqueOrThrow({ where: { id: auth.userId } });
    const ok = account.passwordHash ? await verifyPassword(account.passwordHash, current) : false;
    if (!ok) throw new ApiError(HttpStatus.BAD_REQUEST, 'auth.wrong_password');
    await tx.userAccount.update({
      where: { id: auth.userId },
      data: { passwordHash: await hashPassword(password) },
    });
    await tx.authSession.updateMany({
      where: { userId: auth.userId, revokedAt: null, id: { not: auth.sessionId } },
      data: { revokedAt: new Date() },
    });
  }

  private async listGyms(userId: string): Promise<GymSummary[]> {
    const rows = await this.db.join({ userId, gymId: null }, (tx) =>
      tx.gymRoleAssignment.findMany({ where: { userId }, include: { gym: true } }),
    );
    const byGym = new Map<string, GymSummary>();
    for (const row of rows) {
      if (row.gym.status !== 'active') continue;
      const entry = byGym.get(row.gymId) ?? {
        id: row.gym.id,
        name: row.gym.name,
        slug: row.gym.slug,
        roles: [],
      };
      entry.roles.push(row.role);
      byGym.set(row.gymId, entry);
    }
    return [...byGym.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  private async createSession(
    userId: string,
    gymId: string | null,
    userAgent: string | undefined,
  ): Promise<IssuedSession> {
    const token = newToken();
    const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY_MS);
    await this.prisma.authSession.create({
      data: {
        userId,
        gymId,
        tokenHash: hashToken(token),
        expiresAt,
        userAgent: userAgent?.slice(0, 300) ?? null,
      },
    });
    return { token, expiresAt };
  }

  /** Failures for this email in the window, counting only those after its last success. */
  private async isLockedOut(email: string): Promise<boolean> {
    const since = new Date(Date.now() - LOCKOUT_WINDOW_MIN * 60_000);
    const lastSuccess = await this.prisma.loginAttempt.findFirst({
      where: { email, succeeded: true, at: { gte: since } },
      orderBy: { at: 'desc' },
    });
    const failures = await this.prisma.loginAttempt.count({
      where: { email, succeeded: false, at: { gte: lastSuccess?.at ?? since } },
    });
    return failures >= LOCKOUT_FAILURES;
  }
}
