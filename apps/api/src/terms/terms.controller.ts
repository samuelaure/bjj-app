import { createHash } from 'node:crypto';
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
import {
  acceptTermsSchema,
  approveTermsSchema,
  termsInputSchema,
  type AcceptTerms,
  type PendingTerms,
  type TermsDoc,
  type TermsInput,
} from '@bjj/shared';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { ApiError, conflict, notFound } from '../common/errors.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';
import { peopleOf } from '../schedule/schedule.controller.js';

/** The hash stored with every acceptance: what exactly was shown, title and body. */
const hashOf = (title: string, body: string) =>
  createHash('sha256').update(`${title}\n\n${body}`, 'utf8').digest('hex');

/**
 * Conditions and liability waiver. Versions are immutable once written; only approved versions are
 * asked for, so a draft "pending legal review" is never shown to members (2026-12-02: the gym's
 * lawyer approves before anything goes live). Acceptances are insert-only rows: who, for whom,
 * version, text hash, time, IP, user agent. A new approved version is pending again for everyone.
 */
@Injectable()
export class TermsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  async list(gymId: string): Promise<TermsDoc[]> {
    const rows = await this.db.tx.termsDocument.findMany({
      where: { gymId },
      include: { plan: true, _count: { select: { acceptances: true } } },
      orderBy: [{ planId: 'asc' }, { version: 'desc' }],
    });
    return rows.map((d) => ({
      id: d.id,
      planId: d.planId,
      planName: d.plan?.name ?? null,
      version: d.version,
      title: d.title,
      body: d.body,
      status: d.status as TermsDoc['status'],
      createdAt: d.createdAt.toISOString(),
      approvedAt: d.approvedAt?.toISOString() ?? null,
      acceptances: d._count.acceptances,
    }));
  }

  async create(auth: AuthContext, input: TermsInput) {
    const gymId = auth.gymId!;
    const tx = this.db.tx;
    if (
      input.planId &&
      !(await tx.membershipPlan.findFirst({ where: { id: input.planId, gymId } }))
    ) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'members.invalid_plan');
    }
    const last = await tx.termsDocument.findFirst({
      where: { gymId, planId: input.planId },
      orderBy: { version: 'desc' },
    });
    const row = await tx.termsDocument.create({
      data: {
        gymId,
        planId: input.planId,
        version: (last?.version ?? 0) + 1,
        title: input.title,
        body: input.body,
        bodyHash: hashOf(input.title, input.body),
        createdBy: auth.userId,
      },
    });
    await this.audit.record({
      entity: 'terms_document',
      entityId: row.id,
      action: 'create',
      after: { planId: input.planId, version: row.version, bodyHash: row.bodyHash },
    });
  }

  async approve(auth: AuthContext, id: string) {
    const tx = this.db.tx;
    const row = await tx.termsDocument.findFirst({ where: { id, gymId: auth.gymId! } });
    if (!row) throw notFound();
    if (row.status === 'approved') throw conflict('terms.already_approved');
    await tx.termsDocument.update({
      where: { id },
      data: { status: 'approved', approvedBy: auth.userId, approvedAt: new Date() },
    });
    await this.audit.record({
      entity: 'terms_document',
      entityId: id,
      action: 'approve',
      after: { version: row.version, bodyHash: row.bodyHash },
    });
  }

  /** Latest approved general text, and latest approved text of the person's plan. */
  async pending(auth: AuthContext): Promise<PendingTerms[]> {
    const gymId = auth.gymId!;
    const tx = this.db.tx;
    const people = await peopleOf(tx, gymId, auth.userId);
    if (people.length === 0) return [];
    const approved = await tx.termsDocument.findMany({
      where: { gymId, status: 'approved' },
      orderBy: { version: 'desc' },
    });
    const latest = new Map<string, (typeof approved)[number]>();
    for (const d of approved) {
      const scope = d.planId ?? 'general';
      if (!latest.has(scope)) latest.set(scope, d);
    }
    const accepted = await tx.termsAcceptance.findMany({
      where: { gymId, personId: { in: people.map((p) => p.id) } },
      select: { documentId: true, personId: true },
    });
    const done = new Set(accepted.map((a) => `${a.documentId}|${a.personId}`));
    const out: PendingTerms[] = [];
    for (const p of people) {
      for (const d of [latest.get('general'), p.planId ? latest.get(p.planId) : undefined]) {
        if (!d || done.has(`${d.id}|${p.id}`)) continue;
        out.push({
          documentId: d.id,
          personId: p.id,
          personName: `${p.firstName} ${p.lastName}`,
          forMinor: p.kind === 'kid',
          version: d.version,
          title: d.title,
          body: d.body,
        });
      }
    }
    return out;
  }

  async accept(
    auth: AuthContext,
    input: AcceptTerms,
    ip: string | undefined,
    ua: string | undefined,
  ) {
    const gymId = auth.gymId!;
    const tx = this.db.tx;
    const pending = await this.pending(auth);
    // Only what is actually pending for this account: someone else's person, a draft or an
    // outdated version are all refused the same way.
    if (!pending.some((p) => p.documentId === input.documentId && p.personId === input.personId)) {
      throw notFound();
    }
    const doc = await tx.termsDocument.findFirstOrThrow({ where: { id: input.documentId, gymId } });
    const row = await tx.termsAcceptance.create({
      data: {
        gymId,
        documentId: doc.id,
        userId: auth.userId,
        personId: input.personId,
        version: doc.version,
        bodyHash: doc.bodyHash,
        ip: ip?.slice(0, 64) ?? null,
        userAgent: ua?.slice(0, 400) ?? null,
      },
    });
    await this.audit.record({
      entity: 'terms_acceptance',
      entityId: row.id,
      action: 'accept',
      after: { documentId: doc.id, personId: input.personId, version: doc.version },
    });
  }
}

@Controller()
export class TermsController {
  constructor(private readonly terms: TermsService) {}

  @Get('terms')
  @Roles('admin')
  list(@Auth() auth: AuthContext) {
    return this.terms.list(auth.gymId!);
  }

  @Post('terms')
  @HttpCode(204)
  @Roles('admin')
  create(@Auth() auth: AuthContext, @Body(new ZodPipe(termsInputSchema)) body: TermsInput) {
    return this.terms.create(auth, body);
  }

  @Post('terms/:id/approve')
  @HttpCode(204)
  @Roles('admin')
  approve(
    @Auth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(approveTermsSchema)) _body: { confirm: true },
  ) {
    return this.terms.approve(auth, id);
  }

  @Get('portal/terms')
  @Roles('member')
  pending(@Auth() auth: AuthContext) {
    return this.terms.pending(auth);
  }

  @Post('portal/terms/accept')
  @HttpCode(204)
  @Roles('member')
  accept(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(acceptTermsSchema)) body: AcceptTerms,
    @Req() req: Request,
  ) {
    return this.terms.accept(auth, body, req.ip, req.get('user-agent'));
  }
}

@Module({ controllers: [TermsController], providers: [TermsService] })
export class TermsModule {}
