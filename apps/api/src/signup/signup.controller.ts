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
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { discardSignupSchema, signupSchema, type PublicGym, type SignupRow } from '@bjj/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Public, Roles } from '../auth/decorators.js';
import { ApiError, conflict, notFound } from '../common/errors.js';
import { gymDay, toDbDate } from '../common/gym-clock.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';

type Signup = z.output<typeof signupSchema>;

/**
 * Public self-registration. Lands as a request (or trial), never directly as a member: the desk
 * approves (members are created) or discards (personal data cleared). Spam: a honeypot field and
 * a per-IP limit; the desk's approval is the real filter until e-mail verification exists
 * (it needs Resend on, docs/email.md).
 */
@Injectable()
export class SignupService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Public routes run without a session, hence without a DB context: find the gym by slug, then
   * run the rest inside that gym's context so RLS applies exactly as for logged-in requests.
   */
  private async inGym<T>(
    slug: string,
    fn: (gymId: string, name: string) => Promise<T>,
  ): Promise<T> {
    const gym = await this.db.run({ userId: null, gymId: null }, (tx) =>
      tx.gym.findUnique({ where: { slug } }),
    );
    if (!gym || gym.status !== 'active') throw notFound();
    return this.db.run({ userId: null, gymId: gym.id }, () => fn(gym.id, gym.name));
  }

  private async latestTerms(gymId: string) {
    return this.db.tx.termsDocument.findFirst({
      where: { gymId, planId: null, status: 'approved' },
      orderBy: { version: 'desc' },
    });
  }

  async publicGym(slug: string): Promise<PublicGym> {
    return this.inGym(slug, async (gymId, name) => {
      const gym = { id: gymId, name };
      const [plans, terms] = await Promise.all([
        this.db.tx.membershipPlan.findMany({
          where: { gymId: gym.id, active: true },
          orderBy: { name: 'asc' },
        }),
        this.latestTerms(gym.id),
      ]);
      return {
        name: gym.name,
        plans: plans.map((p) => ({
          id: p.id,
          name: p.name,
          feeCents: p.feeCents,
          periodMonths: p.periodMonths,
        })),
        terms: terms
          ? { id: terms.id, title: terms.title, body: terms.body, version: terms.version }
          : null,
      };
    });
  }

  async submit(slug: string, input: Signup, ip: string | undefined, ua: string | undefined) {
    // A bot filled the hidden field: answer as if it worked, store nothing.
    if (input.website) return;
    await this.inGym(slug, async (gymId) => {
      const gym = { id: gymId };
      const tx = this.db.tx;
      const terms = await this.latestTerms(gym.id);
      if (terms && (!input.acceptedTerms || input.termsDocumentId !== terms.id)) {
        throw new ApiError(HttpStatus.BAD_REQUEST, 'signup.terms_required');
      }
      if (
        input.planId &&
        !(await tx.membershipPlan.findFirst({
          where: { id: input.planId, gymId: gym.id, active: true },
        }))
      ) {
        throw new ApiError(HttpStatus.BAD_REQUEST, 'members.invalid_plan');
      }
      // What is kept: the person data and wishes (not the honeypot nor the terms flags, which are
      // stored as the document id and hash below).
      const payload = {
        as: input.as,
        firstName: input.firstName,
        lastName: input.lastName,
        email: input.email,
        phone: input.phone,
        birthDate: input.birthDate,
        kids: input.kids,
        planId: input.planId,
        wantsTrial: input.wantsTrial,
        message: input.message,
      };
      await tx.signupRequest.create({
        data: {
          gymId: gym.id,
          payload,
          wantsTrial: input.wantsTrial,
          termsDocumentId: terms?.id ?? null,
          termsHash: terms?.bodyHash ?? null,
          ip: ip?.slice(0, 64) ?? null,
          userAgent: ua?.slice(0, 400) ?? null,
        },
      });
    });
  }

  async list(gymId: string): Promise<SignupRow[]> {
    const tx = this.db.tx;
    const rows = await tx.signupRequest.findMany({
      where: { gymId, status: 'pending' },
      orderBy: { createdAt: 'asc' },
    });
    const plans = new Map(
      (await tx.membershipPlan.findMany({ where: { gymId } })).map((p) => [p.id, p.name]),
    );
    const terms = new Map(
      (await tx.termsDocument.findMany({ where: { gymId } })).map((d) => [d.id, d.version]),
    );
    return rows.map((r) => {
      const p = r.payload as Signup;
      return {
        id: r.id,
        status: r.status as SignupRow['status'],
        as: p.as,
        name: `${p.firstName} ${p.lastName}`,
        email: p.email,
        phone: p.phone,
        kids: p.kids.map((k) => `${k.firstName} ${k.lastName}`),
        planName: p.planId ? (plans.get(p.planId) ?? null) : null,
        wantsTrial: r.wantsTrial,
        message: p.message,
        acceptedTermsVersion: r.termsDocumentId ? (terms.get(r.termsDocumentId) ?? null) : null,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  /** Creates the member(s): the adult, or the guardian and each kid (white belt, today's date). */
  async approve(auth: AuthContext, id: string) {
    const gymId = auth.gymId!;
    const tx = this.db.tx;
    const req = await tx.signupRequest.findFirst({ where: { id, gymId } });
    if (!req) throw notFound();
    if (req.status !== 'pending') throw conflict('signup.already_decided');
    const p = req.payload as Signup;
    const gym = await tx.gym.findUniqueOrThrow({ where: { id: gymId } });
    const today = gymDay(gym.timezone);
    const plan = p.planId
      ? await tx.membershipPlan.findFirst({ where: { id: p.planId, gymId, active: true } })
      : null;
    const billing = plan
      ? {
          planId: plan.id,
          billingDay: Math.min(28, Number(today.date.slice(8))),
          planStartedOn: toDbDate(today.date),
        }
      : {};
    const created: string[] = [];
    if (p.as === 'adult') {
      const m = await tx.person.create({
        data: {
          gymId,
          kind: 'adult',
          firstName: p.firstName,
          lastName: p.lastName,
          email: p.email,
          phone: p.phone,
          birthDate: p.birthDate ? toDbDate(p.birthDate) : null,
          belt: 'white',
          ...billing,
        },
      });
      created.push(m.id);
    } else {
      const g = await tx.person.create({
        data: {
          gymId,
          kind: 'guardian',
          firstName: p.firstName,
          lastName: p.lastName,
          email: p.email,
          phone: p.phone,
        },
      });
      for (const k of p.kids) {
        const m = await tx.person.create({
          data: {
            gymId,
            kind: 'kid',
            firstName: k.firstName,
            lastName: k.lastName,
            birthDate: k.birthDate ? toDbDate(k.birthDate) : null,
            belt: 'white',
            guardianId: g.id,
            ...billing,
          },
        });
        created.push(m.id);
      }
    }
    for (const personId of created) {
      await this.audit.record({
        entity: 'person',
        entityId: personId,
        action: 'create',
        after: { from: 'signup', signupId: id },
      });
    }
    await tx.signupRequest.update({
      where: { id },
      data: { status: 'approved', decidedBy: auth.userId, decidedAt: new Date() },
    });
    return { members: created };
  }

  /** Discard: the personal data goes (data minimisation); the row stays as a counted, dated event. */
  async discard(auth: AuthContext, id: string, note: string) {
    const tx = this.db.tx;
    const req = await tx.signupRequest.findFirst({ where: { id, gymId: auth.gymId! } });
    if (!req) throw notFound();
    if (req.status !== 'pending') throw conflict('signup.already_decided');
    await tx.signupRequest.update({
      where: { id },
      data: {
        status: 'discarded',
        payload: {},
        ip: null,
        userAgent: null,
        decidedBy: auth.userId,
        decidedAt: new Date(),
        note,
      },
    });
  }
}

@Controller()
export class SignupController {
  constructor(private readonly signup: SignupService) {}

  @Get('public/gyms/:slug')
  @Public()
  publicGym(@Param('slug') slug: string) {
    return this.signup.publicGym(slug);
  }

  @Post('public/gyms/:slug/signup')
  @Public()
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60 * 60_000 } })
  submit(
    @Param('slug') slug: string,
    @Body(new ZodPipe(signupSchema)) body: Signup,
    @Req() req: Request,
  ) {
    return this.signup.submit(slug, body, req.ip, req.get('user-agent'));
  }

  @Get('signups')
  @Roles('admin', 'reception')
  list(@Auth() auth: AuthContext) {
    return this.signup.list(auth.gymId!);
  }

  @Post('signups/:id/approve')
  @Roles('admin', 'reception')
  approve(@Auth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.signup.approve(auth, id);
  }

  @Post('signups/:id/discard')
  @HttpCode(204)
  @Roles('admin', 'reception')
  discard(
    @Auth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(discardSignupSchema)) body: { note: string },
  ) {
    return this.signup.discard(auth, id, body.note);
  }
}

@Module({ controllers: [SignupController], providers: [SignupService] })
export class SignupModule {}
