import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  memberInputSchema,
  type MemberEvent,
  type Belt,
  type GuardianInput,
  type Member,
  type MemberInputParsed,
} from '@bjj/shared';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { ApiError, conflict, notFound } from '../common/errors.js';
import { fromDbDate, toDbDate } from '../common/gym-clock.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PaymentsModule, PaymentsService } from '../payments/payments.controller.js';

const memberInclude = { plan: true, guardian: true } satisfies Prisma.PersonInclude;
type Billing = {
  status: Member['paymentStatus'];
  nextDue: string | null;
  daysLate: number;
  pause: { from: string; until: string } | null;
  pausedNow: boolean;
};
type PersonRow = Prisma.PersonGetPayload<{ include: typeof memberInclude }>;

/**
 * Members are `person` rows of kind adult or kid; a kid's guardian is another `person` row
 * (kind guardian) edited through the kid's form, never on its own. Every query relies on RLS for
 * the gym boundary; the explicit gymId filters are for clarity, not the security control.
 */
@Injectable()
export class MembersService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly payments: PaymentsService,
  ) {}

  /**
   * The whole active roster in one call. Search and filtering happen on the device: a gym has
   * tens to a few hundred members, and filtering locally is instant on a phone and works with the
   * accent-insensitive matching people expect ("jose" finds "José") without a DB extension.
   */
  async list(gymId: string, archived = false): Promise<Member[]> {
    const tx = this.db.tx;
    const rows = await tx.person.findMany({
      where: {
        gymId,
        kind: { in: ['adult', 'kid'] },
        archivedAt: archived ? { not: null } : null,
      },
      include: memberInclude,
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });
    const billing = await this.payments.billingFor(gymId, rows);
    const extras = await this.payments.extrasFor(gymId, rows);
    return rows.map((r) => toMember(r, billing.get(r.id)!, extras.get(r.id)!));
  }

  /** Archived members too: their page stays reachable to restore them or read their history. */
  async get(gymId: string, id: string): Promise<Member> {
    const row = await this.findMember(gymId, id, true);
    const billing = await this.payments.billingFor(gymId, [row]);
    const extras = await this.payments.extrasFor(gymId, [row]);
    return toMember(row, billing.get(row.id)!, extras.get(row.id)!);
  }

  /** Every recorded change to the member, newest first: transitions and edits, with who did it. */
  async history(gymId: string, id: string): Promise<MemberEvent[]> {
    const tx = this.db.tx;
    await this.findMember(gymId, id, true);
    const rows = await tx.auditLog.findMany({
      where: { gymId, entity: 'person', entityId: id },
      orderBy: { at: 'desc' },
      take: 200,
    });
    const actors = await tx.userAccount.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.actorUserId).filter((x) => x !== null))] } },
      select: { id: true, displayName: true },
    });
    const name = new Map(actors.map((a) => [a.id, a.displayName]));
    return rows.map((r) => {
      const after = (r.after ?? {}) as Record<string, unknown>;
      const detail = typeof after.reason === 'string' ? after.reason : null;
      return {
        at: r.at.toISOString(),
        action: r.action,
        actorName: r.actorUserId ? (name.get(r.actorUserId) ?? null) : null,
        detail,
      };
    });
  }

  /** Leaving the gym: archived, never deleted — payments and attendance stay history. */
  async setArchived(gymId: string, id: string, archived: boolean): Promise<Member> {
    const row = await this.findMember(gymId, id, true);
    if (archived === (row.archivedAt !== null)) return this.get(gymId, id);
    await this.db.tx.person.update({
      where: { id },
      data: { archivedAt: archived ? new Date() : null },
    });
    await this.audit.record({
      entity: 'person',
      entityId: id,
      action: archived ? 'archive' : 'restore',
    });
    return this.get(gymId, id);
  }

  async create(gymId: string, input: MemberInputParsed): Promise<Member> {
    const tx = this.db.tx;
    await this.assertPlan(gymId, input.planId);
    const guardianId =
      input.kind === 'kid' ? await this.createGuardian(gymId, input.guardian!) : null;
    const row = await tx.person.create({
      data: {
        gymId,
        ...memberFields(input),
        guardianId,
        planStartedOn: input.planId ? new Date() : null,
      },
      include: memberInclude,
    });
    await this.audit.record({
      entity: 'person',
      entityId: row.id,
      action: 'create',
      after: { ...memberFields(input), guardianId },
    });
    return this.get(gymId, row.id);
  }

  async update(gymId: string, id: string, input: MemberInputParsed): Promise<Member> {
    const tx = this.db.tx;
    const current = await this.findMember(gymId, id);
    await this.assertPlan(gymId, input.planId);

    let guardianId: string | null = null;
    if (input.kind === 'kid') {
      const guardian = input.guardian!;
      if (current.guardianId) {
        guardianId = current.guardianId;
        await tx.person.update({ where: { id: guardianId }, data: guardianFields(guardian) });
      } else {
        guardianId = await this.createGuardian(gymId, guardian);
      }
    }
    // Kid → adult keeps the old guardian row (unlinked): it may be the guardian of a sibling, and
    // deleting people is not allowed anyway.

    // A different plan restarts the minimum-stay clock.
    const planStartedOn =
      input.planId === current.planId ? current.planStartedOn : input.planId ? new Date() : null;
    await tx.person.update({
      where: { id },
      data: { ...memberFields(input), guardianId, planStartedOn },
    });
    // One e-mail per member: when the record's e-mail changes and it has a portal login, the login
    // follows (for a kid, the guardian's). Refused for accounts shared with another gym.
    await this.syncLogin(current.userId, input.email, current.email);
    if (input.kind === 'kid' && current.guardian) {
      await this.syncLogin(current.guardian.userId, input.guardian!.email, current.guardian.email);
    }
    await this.audit.record({
      entity: 'person',
      entityId: id,
      // A kind change is its own explicit action in the UI (it changes guardian and conditions),
      // so the history names it.
      action: current.kind !== input.kind ? 'type_change' : 'update',
      before: snapshot(current),
      after: { ...memberFields(input), guardianId },
    });
    return this.get(gymId, id);
  }

  private async syncLogin(userId: string | null, next: string | null, before: string | null) {
    if (!userId || !next || next === before) return;
    try {
      await this.db.tx.$executeRaw`SELECT app_update_account(${userId}::uuid, NULL, ${next})`;
    } catch (e) {
      if (String(e).includes('user_account_email_key')) throw conflict('portal.account_in_use');
      throw new ApiError(HttpStatus.CONFLICT, 'members.login_not_editable');
    }
  }

  private async findMember(gymId: string, id: string, withArchived = false): Promise<PersonRow> {
    const row = await this.db.tx.person.findFirst({
      where: {
        id,
        gymId,
        kind: { in: ['adult', 'kid'] },
        ...(withArchived ? {} : { archivedAt: null }),
      },
      include: memberInclude,
    });
    if (!row) throw notFound();
    return row;
  }

  /**
   * A plan id the caller's gym can't see (another gym's, or retired) is a client error. Without
   * this check the composite FK person_plan_same_gym still refuses it, but as a 500 with a stack
   * trace (seen in the cross-gym test) — the FK stays as the backstop, not the user-facing check.
   */
  private async assertPlan(gymId: string, planId: string | null) {
    if (!planId) return;
    const plan = await this.db.tx.membershipPlan.findFirst({
      where: { id: planId, gymId, active: true },
    });
    if (!plan) throw new ApiError(HttpStatus.BAD_REQUEST, 'members.invalid_plan');
  }

  private async createGuardian(gymId: string, g: GuardianInput): Promise<string> {
    const row = await this.db.tx.person.create({
      data: { gymId, kind: 'guardian', ...guardianFields(g) },
    });
    await this.audit.record({
      entity: 'person',
      entityId: row.id,
      action: 'create',
      after: { kind: 'guardian', ...guardianFields(g) },
    });
    return row.id;
  }
}

function memberFields(input: MemberInputParsed) {
  return {
    kind: input.kind,
    firstName: input.firstName,
    lastName: input.lastName,
    phone: input.phone,
    email: input.email,
    birthDate: input.birthDate ? toDbDate(input.birthDate) : null,
    belt: input.belt,
    stripes: input.stripes,
    planId: input.planId,
    billingDay: input.planId ? input.billingDay : null,
  };
}

function guardianFields(g: GuardianInput) {
  return { firstName: g.firstName, lastName: g.lastName, phone: g.phone, email: g.email };
}

function snapshot(r: PersonRow) {
  return {
    kind: r.kind,
    firstName: r.firstName,
    lastName: r.lastName,
    phone: r.phone,
    email: r.email,
    birthDate: r.birthDate ? fromDbDate(r.birthDate) : null,
    belt: r.belt,
    stripes: r.stripes,
    planId: r.planId,
    guardianId: r.guardianId,
  };
}

type Extras = { extras: Member['extras']; commitmentEndsOn: string | null };

function toMember(r: PersonRow, billing: Billing, x: Extras): Member {
  return {
    id: r.id,
    kind: r.kind as Member['kind'],
    firstName: r.firstName,
    lastName: r.lastName,
    phone: r.phone,
    email: r.email,
    birthDate: r.birthDate ? fromDbDate(r.birthDate) : null,
    // person_member_belt (migration) guarantees a belt on adult and kid rows.
    belt: r.belt as Belt,
    stripes: r.stripes,
    planId: r.planId,
    planName: r.plan?.name ?? null,
    joinedOn: fromDbDate(r.joinedOn),
    billingDay: r.billingDay,
    guardian: r.guardian
      ? {
          id: r.guardian.id,
          firstName: r.guardian.firstName,
          lastName: r.guardian.lastName,
          phone: r.guardian.phone,
          email: r.guardian.email,
        }
      : null,
    paymentStatus: billing.status,
    nextDue: billing.nextDue,
    daysLate: billing.daysLate,
    archived: r.archivedAt !== null,
    isDemo: r.isDemo,
    hasPortal: (r.userId ?? r.guardian?.userId ?? null) !== null,
    checkinToken: r.checkinToken,
    extras: x.extras,
    commitmentEndsOn: x.commitmentEndsOn,
    pause: billing.pause,
    membershipState: r.archivedAt
      ? 'left'
      : !r.planId
        ? 'no_plan'
        : billing.pausedNow
          ? 'paused'
          : billing.status === 'inactive'
            ? 'inactive'
            : billing.status === 'overdue'
              ? 'overdue'
              : 'active',
  };
}

// Instructors read the roster (they take attendance); only admin and reception change it.
@Controller()
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get('members')
  @Roles('admin', 'reception', 'instructor')
  list(@Auth() auth: AuthContext, @Query('archived') archived?: string) {
    return this.members.list(auth.gymId!, archived === '1');
  }

  @Get('members/:id/history')
  @Roles('admin', 'reception')
  history(@Auth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.members.history(auth.gymId!, id);
  }

  @Post('members/:id/archive')
  @Roles('admin', 'reception')
  archive(@Auth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.members.setArchived(auth.gymId!, id, true);
  }

  @Post('members/:id/restore')
  @Roles('admin', 'reception')
  restore(@Auth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.members.setArchived(auth.gymId!, id, false);
  }

  @Get('members/:id')
  @Roles('admin', 'reception', 'instructor')
  get(@Auth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.members.get(auth.gymId!, id);
  }

  @Post('members')
  @Roles('admin', 'reception')
  create(@Auth() auth: AuthContext, @Body(new ZodPipe(memberInputSchema)) body: MemberInputParsed) {
    return this.members.create(auth.gymId!, body);
  }

  @Put('members/:id')
  @Roles('admin', 'reception')
  update(
    @Auth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(memberInputSchema)) body: MemberInputParsed,
  ) {
    return this.members.update(auth.gymId!, id, body);
  }
}

@Module({
  imports: [PaymentsModule],
  controllers: [MembersController],
  providers: [MembersService],
  exports: [MembersService],
})
export class MembersModule {}
