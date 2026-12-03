import {
  Body,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  createStaffRequestSchema,
  updateStaffRequestSchema,
  updateStaffRolesRequestSchema,
  type UpdateStaffRequest,
  STAFF_ASSIGNABLE_ROLES,
  type CreateStaffRequest,
  type GymRole,
  type PasswordLinkResponse,
  type StaffMember,
} from '@bjj/shared';
import { AuditService } from '../audit/audit.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { conflict, notFound } from '../common/errors.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';
import { MailService } from '../mail/mail.service.js';

const STAFF_ROLE_SET = new Set<GymRole>(STAFF_ASSIGNABLE_ROLES);

/**
 * Gym-level user management for staff (admin, reception, instructor). Students arrive with
 * Release 1 through `person`, not here. Every query relies on RLS for the gym boundary; the
 * explicit gymId filters are for clarity, not the security control.
 */
@Injectable()
export class StaffService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly mail: MailService,
  ) {}

  async list(gymId: string): Promise<StaffMember[]> {
    const rows = await this.db.tx.gymRoleAssignment.findMany({
      where: { gymId, role: { in: [...STAFF_ASSIGNABLE_ROLES] } },
      include: { user: true },
    });
    const byUser = new Map<string, StaffMember>();
    for (const r of rows) {
      const m = byUser.get(r.userId) ?? {
        userId: r.userId,
        email: r.user.email,
        displayName: r.user.displayName,
        roles: [],
        hasPassword: r.user.passwordHash !== null,
      };
      m.roles.push(r.role);
      byUser.set(r.userId, m);
    }
    return [...byUser.values()].sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'));
  }

  async create(gymId: string, input: CreateStaffRequest): Promise<PasswordLinkResponse> {
    const tx = this.db.tx;
    const [row] = await tx.$queryRaw<{ id: string }[]>`
      SELECT app_ensure_account(${input.email}, ${input.displayName}) AS id`;
    const userId = row!.id;
    await tx.gymRoleAssignment.createMany({
      data: input.roles.map((role) => ({ gymId, userId, role })),
      skipDuplicates: true,
    });
    await this.audit.record({
      entity: 'gym_role',
      entityId: userId,
      action: 'grant',
      after: { roles: input.roles },
    });

    const user = await tx.userAccount.findUniqueOrThrow({ where: { id: userId } });
    const url = user.passwordHash ? null : await this.auth.issuePasswordLink(tx, userId);
    if (url) {
      await this.mail.send({
        gymId,
        type: 'access',
        to: input.email,
        data: { name: input.displayName, url },
      });
    }
    return { url };
  }

  async setRoles(auth: AuthContext, userId: string, roles: GymRole[]): Promise<void> {
    const gymId = auth.gymId!;
    const tx = this.db.tx;
    const current = await tx.gymRoleAssignment.findMany({ where: { gymId, userId } });
    if (current.length === 0) throw notFound();
    // An admin removing their own admin role could leave the gym with nobody able to manage it.
    if (userId === auth.userId && !roles.includes('admin'))
      throw conflict('staff.cannot_demote_self');

    const before = current.map((r) => r.role).filter((r) => STAFF_ROLE_SET.has(r));
    await tx.gymRoleAssignment.deleteMany({
      where: { gymId, userId, role: { in: [...STAFF_ASSIGNABLE_ROLES] } },
    });
    if (roles.length > 0) {
      await tx.gymRoleAssignment.createMany({
        data: roles.map((role) => ({ gymId, userId, role })),
      });
    }
    await this.audit.record({
      entity: 'gym_role',
      entityId: userId,
      action: 'set',
      before: { roles: before },
      after: { roles },
    });
  }

  /**
   * Name and roles in one go. Roles [] is the logical "leave the team": the account and its
   * history stay, it just no longer opens this gym (audit keeps who removed whom).
   */
  async update(auth: AuthContext, userId: string, body: UpdateStaffRequest): Promise<void> {
    await this.setRoles(auth, userId, body.roles);
    const user = await this.db.tx.userAccount.findUnique({ where: { id: userId } });
    if (user && user.displayName !== body.displayName && body.roles.length > 0) {
      await this.db.tx
        .$executeRaw`SELECT app_update_account(${userId}::uuid, ${body.displayName}, NULL)`;
    }
  }

  async passwordLink(gymId: string, userId: string): Promise<PasswordLinkResponse> {
    const tx = this.db.tx;
    const member = await tx.gymRoleAssignment.findFirst({ where: { gymId, userId } });
    if (!member) throw notFound();
    const url = await this.auth.issuePasswordLink(tx, userId);
    if (!url) throw conflict('staff.password_link_not_allowed');
    await this.audit.record({ entity: 'user_account', entityId: userId, action: 'password_link' });
    return { url };
  }
}

@Controller('staff')
@Roles('admin')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  list(@Auth() auth: AuthContext) {
    return this.staff.list(auth.gymId!);
  }

  @Post()
  create(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(createStaffRequestSchema)) body: CreateStaffRequest,
  ) {
    return this.staff.create(auth.gymId!, body);
  }

  @Put(':userId/roles')
  @HttpCode(204)
  setRoles(
    @Auth() auth: AuthContext,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body(new ZodPipe(updateStaffRolesRequestSchema)) body: { roles: GymRole[] },
  ) {
    return this.staff.setRoles(auth, userId, body.roles);
  }

  @Put(':userId')
  @HttpCode(204)
  update(
    @Auth() auth: AuthContext,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body(new ZodPipe(updateStaffRequestSchema)) body: UpdateStaffRequest,
  ) {
    return this.staff.update(auth, userId, body);
  }

  @Post(':userId/password-link')
  passwordLink(@Auth() auth: AuthContext, @Param('userId', new ParseUUIDPipe()) userId: string) {
    return this.staff.passwordLink(auth.gymId!, userId);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [StaffController],
  providers: [StaffService],
})
export class StaffModule {}
