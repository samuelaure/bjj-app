import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  gymSettingsSchema,
  paymentMethodInputSchema,
  planInputSchema,
  portalAccessSchema,
  type GymSettings,
  type MethodDetails,
  type PaymentMethodKind,
  type PasswordLinkResponse,
  type PaymentMethod,
  type Plan,
} from '@bjj/shared';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { conflict, notFound } from '../common/errors.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';
import { MailService } from '../mail/mail.service.js';
import { Prisma, type MembershipPlan } from '../generated/prisma/client.js';

type PlanBody = z.output<typeof planInputSchema>;
type MethodBody = z.output<typeof paymentMethodInputSchema>;

const toPlan = (p: MembershipPlan): Plan => ({
  id: p.id,
  name: p.name,
  feeCents: p.feeCents,
  periodMonths: p.periodMonths,
  classesPerWeek: p.classesPerWeek,
  minCommitmentMonths: p.minCommitmentMonths,
  active: p.active,
});

const toMethod = (m: {
  id: string;
  name: string;
  kind: string;
  details: unknown;
  active: boolean;
}): PaymentMethod => ({
  id: m.id,
  name: m.name,
  kind: m.kind as PaymentMethodKind,
  details: (m.details ?? { extra: [] }) as MethodDetails,
  active: m.active,
});

/** A duplicate name (unique per gym) is a user error, not a 500. */
async function uniqueName<T>(code: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw conflict(code);
    }
    throw e;
  }
}

/**
 * The owner's configuration: plans, payment methods, portal logins and clearing the demo data.
 * Plans and methods are never deleted, only deactivated: members and payments keep pointing at
 * them.
 */
@Injectable()
export class SettingsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly mail: MailService,
  ) {}

  async plans(gymId: string, all: boolean): Promise<Plan[]> {
    const rows = await this.db.tx.membershipPlan.findMany({
      where: { gymId, ...(all ? {} : { active: true }) },
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    });
    return rows.map(toPlan);
  }

  async savePlan(gymId: string, id: string | null, body: PlanBody): Promise<Plan> {
    const tx = this.db.tx;
    const before = id ? await tx.membershipPlan.findFirst({ where: { id, gymId } }) : null;
    if (id && !before) throw notFound();
    const data = {
      name: body.name,
      feeCents: body.feeCents,
      periodMonths: body.periodMonths,
      classesPerWeek: body.classesPerWeek,
      minCommitmentMonths: body.minCommitmentMonths,
      active: body.active,
    };
    const row = await uniqueName('settings.duplicate_name', () =>
      id
        ? tx.membershipPlan.update({ where: { id }, data })
        : tx.membershipPlan.create({ data: { gymId, ...data } }),
    );
    await this.audit.record({
      entity: 'membership_plan',
      entityId: row.id,
      action: id ? 'update' : 'create',
      before: before ? toPlan(before) : undefined,
      after: toPlan(row),
    });
    return toPlan(row);
  }

  async methods(gymId: string, all: boolean): Promise<PaymentMethod[]> {
    const rows = await this.db.tx.paymentMethod.findMany({
      where: { gymId, ...(all ? {} : { active: true }) },
      orderBy: [{ active: 'desc' }, { createdAt: 'asc' }],
    });
    return rows.map(toMethod);
  }

  async saveMethod(gymId: string, id: string | null, body: MethodBody): Promise<PaymentMethod> {
    const tx = this.db.tx;
    if (id && !(await tx.paymentMethod.findFirst({ where: { id, gymId } }))) throw notFound();
    const data = { name: body.name, kind: body.kind, details: body.details, active: body.active };
    const row = await uniqueName('settings.duplicate_name', () =>
      id
        ? tx.paymentMethod.update({ where: { id }, data })
        : tx.paymentMethod.create({ data: { gymId, ...data } }),
    );
    await this.audit.record({
      entity: 'payment_method',
      entityId: row.id,
      action: id ? 'update' : 'create',
      after: body,
    });
    return toMethod(row);
  }

  async gym(gymId: string): Promise<GymSettings> {
    const g = await this.db.tx.gym.findUniqueOrThrow({ where: { id: gymId } });
    return {
      name: g.name,
      insuranceCents: g.insuranceCents,
      registrationCents: g.registrationCents,
      graceDays: g.graceDays,
      dueSoonDays: g.dueSoonDays,
      inactiveAfterDays: g.inactiveAfterDays,
    };
  }

  async saveGym(gymId: string, body: GymSettings): Promise<GymSettings> {
    const before = await this.gym(gymId);
    await this.db.tx.gym.update({ where: { id: gymId }, data: body });
    await this.audit.record({
      entity: 'gym',
      entityId: gymId,
      action: 'update',
      before,
      after: body,
    });
    return this.gym(gymId);
  }

  /**
   * Gives a member a portal login: the member themself, or for a kid their guardian (who then
   * sees all their kids). Returns the one-time link to set the password; the desk hands it over
   * (the app sends no e-mail yet).
   */
  async portalAccess(
    gymId: string,
    personId: string,
    email: string,
  ): Promise<PasswordLinkResponse> {
    const tx = this.db.tx;
    const member = await tx.person.findFirst({
      where: { id: personId, gymId, kind: { in: ['adult', 'kid'] } },
      include: { guardian: true },
    });
    if (!member) throw notFound();
    const holder = member.kind === 'kid' ? member.guardian! : member;
    const name = `${holder.firstName} ${holder.lastName}`;
    const [row] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT app_ensure_account(${email}, ${name}) AS id`;
    const userId = row!.id;
    if (holder.userId && holder.userId !== userId) throw conflict('portal.already_linked');
    await tx.gymRoleAssignment.createMany({
      data: [{ gymId, userId, role: 'member', isDemo: member.isDemo }],
      skipDuplicates: true,
    });
    // One e-mail per member: the record keeps the e-mail the access was created with (before
    // 2026-12-02 only the login had it, so the member's page showed none).
    await uniqueName('portal.account_in_use', () =>
      tx.person.update({ where: { id: holder.id }, data: { userId, email } }),
    );
    await this.audit.record({
      entity: 'person',
      entityId: holder.id,
      action: 'portal_access',
      after: { userId },
    });
    const user = await tx.userAccount.findUniqueOrThrow({ where: { id: userId } });
    // An account that already has a password (e.g. a member who is also staff) just logs in.
    const url = user.passwordHash ? null : await this.auth.issuePasswordLink(tx, userId);
    // The link is still returned for the desk to hand over; with e-mail on it also goes by mail.
    if (url) {
      await this.mail.send({
        gymId,
        type: 'access',
        to: email,
        personId: holder.id,
        data: { name: holder.firstName, url },
      });
    }
    return { url };
  }

  /** "Delete test data": archive copy + delete of is_demo rows, in app_purge_demo_data. */
  async purgeDemo(actorId: string) {
    const [row] = await this.db.tx.$queryRaw<
      { counts: Record<string, number> }[]
    >`SELECT app_purge_demo_data(${actorId}::uuid) AS counts`;
    await this.audit.record({
      entity: 'gym',
      entityId: 'demo_data',
      action: 'purge',
      after: row!.counts,
    });
    return row!.counts;
  }
}

@Controller()
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  // Read by the desk (charge, member form) and by members (the portal's report form).
  @Get('plans')
  @Roles('admin', 'reception', 'instructor')
  plans(@Auth() auth: AuthContext, @Query('all') all?: string) {
    return this.settings.plans(auth.gymId!, all === '1');
  }

  @Post('plans')
  @Roles('admin')
  createPlan(@Auth() auth: AuthContext, @Body(new ZodPipe(planInputSchema)) body: PlanBody) {
    return this.settings.savePlan(auth.gymId!, null, body);
  }

  @Put('plans/:id')
  @Roles('admin')
  updatePlan(
    @Auth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(planInputSchema)) body: PlanBody,
  ) {
    return this.settings.savePlan(auth.gymId!, id, body);
  }

  @Get('payment-methods')
  @Roles('admin', 'reception', 'member')
  methods(@Auth() auth: AuthContext, @Query('all') all?: string) {
    return this.settings.methods(auth.gymId!, all === '1');
  }

  @Post('payment-methods')
  @Roles('admin')
  createMethod(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(paymentMethodInputSchema)) body: MethodBody,
  ) {
    return this.settings.saveMethod(auth.gymId!, null, body);
  }

  @Put('payment-methods/:id')
  @Roles('admin')
  updateMethod(
    @Auth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(paymentMethodInputSchema)) body: MethodBody,
  ) {
    return this.settings.saveMethod(auth.gymId!, id, body);
  }

  @Post('members/:id/portal-access')
  @Roles('admin', 'reception')
  portalAccess(
    @Auth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(portalAccessSchema)) body: { email: string },
  ) {
    return this.settings.portalAccess(auth.gymId!, id, body.email);
  }

  @Get('settings/gym')
  @Roles('admin')
  gym(@Auth() auth: AuthContext) {
    return this.settings.gym(auth.gymId!);
  }

  @Put('settings/gym')
  @Roles('admin')
  saveGym(@Auth() auth: AuthContext, @Body(new ZodPipe(gymSettingsSchema)) body: GymSettings) {
    return this.settings.saveGym(auth.gymId!, body);
  }

  @Post('demo-data/purge')
  @Roles('admin')
  purge(@Auth() auth: AuthContext) {
    return this.settings.purgeDemo(auth.userId);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [SettingsController],
  providers: [SettingsService],
})
export class SettingsModule {}
