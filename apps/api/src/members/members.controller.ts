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
} from '@nestjs/common';
import {
  memberInputSchema,
  type Belt,
  type GuardianInput,
  type Member,
  type MemberInputParsed,
  type PaymentStatus,
  type Plan,
} from '@bjj/shared';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { ApiError, notFound } from '../common/errors.js';
import { fromDbDate, gymDay, monthStart, toDbDate } from '../common/gym-clock.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';
import type { Prisma } from '../generated/prisma/client.js';

const memberInclude = { plan: true, guardian: true } satisfies Prisma.PersonInclude;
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
  ) {}

  async plans(gymId: string): Promise<Plan[]> {
    const rows = await this.db.tx.membershipPlan.findMany({
      where: { gymId, active: true },
      orderBy: { name: 'asc' },
    });
    return rows.map((p) => ({ id: p.id, name: p.name, monthlyFeeCents: p.monthlyFeeCents }));
  }

  /**
   * The whole active roster in one call. Search and filtering happen on the device: a gym has
   * tens to a few hundred members, and filtering locally is instant on a phone and works with the
   * accent-insensitive matching people expect ("jose" finds "José") without a DB extension.
   */
  async list(gymId: string): Promise<Member[]> {
    const tx = this.db.tx;
    const rows = await tx.person.findMany({
      where: { gymId, kind: { in: ['adult', 'kid'] }, archivedAt: null },
      include: memberInclude,
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });
    const paid = await this.paidThisMonth(
      gymId,
      rows.map((r) => r.id),
    );
    return rows.map((r) => toMember(r, statusOf(r, paid)));
  }

  async get(gymId: string, id: string): Promise<Member> {
    const row = await this.findMember(gymId, id);
    const paid = await this.paidThisMonth(gymId, [row.id]);
    return toMember(row, statusOf(row, paid));
  }

  async create(gymId: string, input: MemberInputParsed): Promise<Member> {
    const tx = this.db.tx;
    await this.assertPlan(gymId, input.planId);
    const guardianId =
      input.kind === 'kid' ? await this.createGuardian(gymId, input.guardian!) : null;
    const row = await tx.person.create({
      data: { gymId, ...memberFields(input), guardianId },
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

    await tx.person.update({ where: { id }, data: { ...memberFields(input), guardianId } });
    await this.audit.record({
      entity: 'person',
      entityId: id,
      action: 'update',
      before: snapshot(current),
      after: { ...memberFields(input), guardianId },
    });
    return this.get(gymId, id);
  }

  private async findMember(gymId: string, id: string): Promise<PersonRow> {
    const row = await this.db.tx.person.findFirst({
      where: { id, gymId, kind: { in: ['adult', 'kid'] }, archivedAt: null },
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

  /** Ids of members with a live payment for the gym's current month. */
  private async paidThisMonth(gymId: string, personIds: string[]): Promise<Set<string>> {
    if (personIds.length === 0) return new Set();
    const tx = this.db.tx;
    const gym = await tx.gym.findUniqueOrThrow({ where: { id: gymId } });
    const payments = await tx.payment.findMany({
      where: {
        gymId,
        personId: { in: personIds },
        period: monthStart(gymDay(gym.timezone).month),
        voidedAt: null,
      },
      select: { personId: true },
    });
    return new Set(payments.map((p) => p.personId));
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

/** A member without a plan has nothing to owe, so they are neither paid nor pending. */
function statusOf(r: PersonRow, paid: Set<string>): PaymentStatus {
  if (!r.planId) return 'no_plan';
  return paid.has(r.id) ? 'paid' : 'pending';
}

function toMember(r: PersonRow, paymentStatus: PaymentStatus): Member {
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
    guardian: r.guardian
      ? {
          id: r.guardian.id,
          firstName: r.guardian.firstName,
          lastName: r.guardian.lastName,
          phone: r.guardian.phone,
          email: r.guardian.email,
        }
      : null,
    paymentStatus,
  };
}

// Instructors read the roster (they take attendance); only admin and reception change it.
@Controller()
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get('plans')
  @Roles('admin', 'reception', 'instructor')
  plans(@Auth() auth: AuthContext) {
    return this.members.plans(auth.gymId!);
  }

  @Get('members')
  @Roles('admin', 'reception', 'instructor')
  list(@Auth() auth: AuthContext) {
    return this.members.list(auth.gymId!);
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

@Module({ controllers: [MembersController], providers: [MembersService] })
export class MembersModule {}
