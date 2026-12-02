import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  planChangeSchema,
  rejectPlanChangeSchema,
  type PlanChangeInput,
  type PlanChangeRow,
} from '@bjj/shared';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { ApiError, conflict, notFound } from '../common/errors.js';
import { monthStart } from '../common/gym-clock.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PaymentsModule, PaymentsService } from '../payments/payments.controller.js';
import { peopleOf } from '../schedule/schedule.controller.js';

/**
 * Plan changes: the member asks, the desk decides. Approval switches the plan with effect from
 * the next unpaid period — that is, the next charge uses the new plan; what was already paid or
 * is already due keeps the old one. The minimum stay of the current plan is shown, not enforced:
 * the desk decides whether to waive it (gym's call, 2026-12-02).
 */
@Injectable()
export class PlanChangesService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly payments: PaymentsService,
  ) {}

  async request(auth: AuthContext, input: PlanChangeInput) {
    const gymId = auth.gymId!;
    const tx = this.db.tx;
    const person = (await peopleOf(tx, gymId, auth.userId)).find((p) => p.id === input.personId);
    if (!person) throw notFound();
    const plan = await tx.membershipPlan.findFirst({
      where: { id: input.toPlanId, gymId, active: true },
    });
    if (!plan) throw new ApiError(HttpStatus.BAD_REQUEST, 'members.invalid_plan');
    if (plan.id === person.planId) throw new ApiError(HttpStatus.BAD_REQUEST, 'plans.same_plan');
    try {
      await tx.planChangeRequest.create({
        data: {
          gymId,
          personId: person.id,
          fromPlanId: person.planId,
          toPlanId: plan.id,
          requestedBy: auth.userId,
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw conflict('plans.request_pending');
      }
      throw e;
    }
  }

  async list(gymId: string): Promise<PlanChangeRow[]> {
    const tx = this.db.tx;
    const rows = await tx.planChangeRequest.findMany({
      where: { gymId, status: 'pending' },
      include: { person: { include: { plan: true } }, toPlan: true },
      orderBy: { createdAt: 'asc' },
    });
    const extras = await this.payments.extrasFor(
      gymId,
      rows.map((r) => r.person),
    );
    return rows.map((r) => ({
      id: r.id,
      personId: r.personId,
      personName: `${r.person.firstName} ${r.person.lastName}`,
      fromPlanName: r.person.plan?.name ?? null,
      toPlanName: r.toPlan.name,
      status: 'pending',
      note: null,
      createdAt: r.createdAt.toISOString(),
      commitmentEndsOn: extras.get(r.personId)!.commitmentEndsOn,
    }));
  }

  async decide(auth: AuthContext, id: string, approve: boolean, note: string | null) {
    const gymId = auth.gymId!;
    const tx = this.db.tx;
    const req = await tx.planChangeRequest.findFirst({
      where: { id, gymId },
      include: { person: true },
    });
    if (!req) throw notFound();
    if (req.status !== 'pending') throw conflict('plans.already_decided');
    if (approve) {
      // Effective from the next unpaid period: that is when the minimum stay of the new plan starts.
      const b = (await this.payments.billingFor(gymId, [req.person])).get(req.personId)!;
      const startsOn = b.nextPeriod ? monthStart(b.nextPeriod) : new Date();
      await tx.person.update({
        where: { id: req.personId },
        data: {
          planId: req.toPlanId,
          planStartedOn: startsOn,
          billingDay: req.person.billingDay ?? 1,
        },
      });
    }
    await tx.planChangeRequest.update({
      where: { id },
      data: {
        status: approve ? 'approved' : 'rejected',
        decidedBy: auth.userId,
        decidedAt: new Date(),
        note,
      },
    });
    await this.audit.record({
      entity: 'plan_change_request',
      entityId: id,
      action: approve ? 'approve' : 'reject',
      after: { personId: req.personId, fromPlanId: req.fromPlanId, toPlanId: req.toPlanId, note },
    });
  }
}

@Controller()
export class PlanChangesController {
  constructor(private readonly changes: PlanChangesService) {}

  @Post('portal/plan-change')
  @HttpCode(204)
  @Roles('member')
  request(@Auth() auth: AuthContext, @Body(new ZodPipe(planChangeSchema)) body: PlanChangeInput) {
    return this.changes.request(auth, body);
  }

  @Get('plan-changes')
  @Roles('admin', 'reception')
  list(@Auth() auth: AuthContext) {
    return this.changes.list(auth.gymId!);
  }

  @Post('plan-changes/:id/approve')
  @HttpCode(204)
  @Roles('admin', 'reception')
  approve(@Auth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.changes.decide(auth, id, true, null);
  }

  @Post('plan-changes/:id/reject')
  @HttpCode(204)
  @Roles('admin', 'reception')
  reject(
    @Auth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(rejectPlanChangeSchema)) body: { note: string },
  ) {
    return this.changes.decide(auth, id, false, body.note);
  }
}

@Module({
  imports: [PaymentsModule],
  controllers: [PlanChangesController],
  providers: [PlanChangesService],
})
export class PlanChangesModule {}
