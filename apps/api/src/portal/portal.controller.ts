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
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  profileSchema,
  rejectReportSchema,
  reportPaymentSchema,
  type Belt,
  type MethodDetails,
  type PaymentMethodKind,
  type Profile,
  type PortalView,
  type ReportRow,
} from '@bjj/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { ApiError, conflict, notFound } from '../common/errors.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';
import { MailService } from '../mail/mail.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PaymentsModule, PaymentsService, toRow } from '../payments/payments.controller.js';
import { peopleOf } from '../schedule/schedule.controller.js';

const MAX_BYTES = 5 * 1024 * 1024;
type UploadedReceipt = { buffer: Buffer; originalname: string; size: number };

/**
 * The type comes from the file's first bytes, never from the client's Content-Type or extension:
 * the desk opens these files, so a renamed HTML or SVG must not be served as an image. Phones
 * send JPEG (iOS converts HEIC on upload from the photo picker), PNG, WebP, HEIC or a PDF.
 */
function sniff(b: Buffer): string | null {
  const ascii = (from: number, to: number) => b.subarray(from, to).toString('latin1');
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (ascii(0, 5) === '%PDF-') return 'application/pdf';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(4, 8) === 'ftyp' && ['heic', 'heix', 'mif1', 'msf1'].includes(ascii(8, 12))) {
    return 'image/heic';
  }
  return null;
}

const reportInclude = { person: true, method: true } satisfies Prisma.PaymentReportInclude;
type ReportWith = Prisma.PaymentReportGetPayload<{ include: typeof reportInclude }>;

const toReport = (r: ReportWith): ReportRow => ({
  id: r.id,
  personId: r.personId,
  personName: `${r.person.firstName} ${r.person.lastName}`,
  methodName: r.method.name,
  amountCents: r.amountCents,
  note: r.note,
  fileName: r.fileName,
  fileType: r.fileType,
  status: r.status,
  reviewNote: r.reviewNote,
  createdAt: r.createdAt.toISOString(),
});

/**
 * Member portal and the desk's review of reported payments. RLS keeps the gym boundary; inside
 * the gym, *which* people a member may see is decided here: the person linked to their account,
 * plus the kids whose guardian is linked to it.
 */
@Injectable()
export class PortalService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly payments: PaymentsService,
    private readonly mail: MailService,
  ) {}

  /** Tell the member who reported a payment what the desk decided. */
  private async notifyDecision(
    gymId: string,
    report: { submittedBy: string; amountCents: number },
    approved: boolean,
    reason = '',
  ) {
    const who = await this.db.tx.userAccount.findUnique({ where: { id: report.submittedBy } });
    if (!who) return;
    await this.mail.send({
      gymId,
      type: 'report_decision',
      to: who.email,
      data: {
        name: who.displayName,
        approved: String(approved),
        amount: `${(report.amountCents / 100).toFixed(2).replace('.', ',')} €`,
        reason,
      },
    });
  }

  private async myPeople(auth: AuthContext) {
    const people = await peopleOf(this.db.tx, auth.gymId!, auth.userId);
    return this.db.tx.person.findMany({
      where: { id: { in: people.map((p) => p.id) } },
      include: { plan: true },
      orderBy: { firstName: 'asc' },
    });
  }

  async view(auth: AuthContext): Promise<PortalView> {
    const tx = this.db.tx;
    const people = await this.myPeople(auth);
    const billing = await this.payments.billingFor(auth.gymId!, people);
    const extras = await this.payments.extrasFor(auth.gymId!, people);
    const [plans, changes] = await Promise.all([
      tx.membershipPlan.findMany({
        where: { gymId: auth.gymId!, active: true },
        orderBy: { name: 'asc' },
      }),
      tx.planChangeRequest.findMany({
        where: { gymId: auth.gymId!, personId: { in: people.map((p) => p.id) }, status: 'pending' },
        include: { toPlan: true },
      }),
    ]);
    const ids = people.map((p) => p.id);
    const [payments, reports, methods] = await Promise.all([
      tx.payment.findMany({
        where: { gymId: auth.gymId!, personId: { in: ids }, voidedAt: null },
        include: { method: true },
        orderBy: { period: 'desc' },
      }),
      tx.paymentReport.findMany({
        where: { gymId: auth.gymId!, personId: { in: ids } },
        include: reportInclude,
        omit: { file: true },
        orderBy: { createdAt: 'desc' },
      }),
      tx.paymentMethod.findMany({ where: { gymId: auth.gymId!, active: true } }),
    ]);
    return {
      people: people.map((p) => {
        const b = billing.get(p.id)!;
        return {
          personId: p.id,
          firstName: p.firstName,
          lastName: p.lastName,
          belt: (p.belt as Belt | null) ?? null,
          stripes: p.stripes,
          checkinToken: p.checkinToken,
          extras: extras.get(p.id)!.extras,
          planId: p.planId,
          planChange: (() => {
            const c = changes.find((x) => x.personId === p.id);
            return c
              ? {
                  id: c.id,
                  personId: p.id,
                  personName: `${p.firstName} ${p.lastName}`,
                  fromPlanName: p.plan?.name ?? null,
                  toPlanName: c.toPlan.name,
                  status: 'pending' as const,
                  note: null,
                  createdAt: c.createdAt.toISOString(),
                  commitmentEndsOn: extras.get(p.id)!.commitmentEndsOn,
                }
              : null;
          })(),
          planName: p.plan?.name ?? null,
          feeCents: p.plan?.feeCents ?? null,
          periodMonths: p.plan?.periodMonths ?? null,
          status: b.status,
          nextDue: b.nextDue,
          payments: payments.filter((x) => x.personId === p.id).map((x) => toRow(x, x.method)),
          reports: reports.filter((x) => x.personId === p.id).map((x) => toReport(x as ReportWith)),
        };
      }),
      gymName: (await tx.gym.findUniqueOrThrow({ where: { id: auth.gymId! } })).name,
      plans: plans.map((p) => ({
        id: p.id,
        name: p.name,
        feeCents: p.feeCents,
        periodMonths: p.periodMonths,
        minCommitmentMonths: p.minCommitmentMonths,
      })),
      methods: methods.map((m) => ({
        id: m.id,
        name: m.name,
        kind: m.kind as PaymentMethodKind,
        details: m.details as MethodDetails,
      })),
    };
  }

  async report(
    auth: AuthContext,
    body: z.output<typeof reportPaymentSchema>,
    file: UploadedReceipt | undefined,
  ) {
    const mine = await this.myPeople(auth);
    // Someone else's person id is a 404, the same answer as one that does not exist.
    if (!mine.some((p) => p.id === body.personId)) throw notFound();
    const tx = this.db.tx;
    const method = await tx.paymentMethod.findFirst({
      where: { id: body.methodId, gymId: auth.gymId!, active: true },
    });
    if (!method) throw new ApiError(HttpStatus.BAD_REQUEST, 'payments.invalid_method');
    // A receipt is required except for cash (handed over in person; nothing to photograph).
    let type: string | null = null;
    if (file) {
      if (file.size > MAX_BYTES) throw new ApiError(HttpStatus.BAD_REQUEST, 'portal.file_too_big');
      type = sniff(file.buffer);
      if (!type) throw new ApiError(HttpStatus.BAD_REQUEST, 'portal.file_type');
    } else if (method.kind !== 'cash') {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'portal.file_required');
    }
    const row = await tx.paymentReport.create({
      data: {
        gymId: auth.gymId!,
        personId: body.personId,
        methodId: method.id,
        amountCents: body.amountCents,
        note: body.note,
        fileName: file ? file.originalname.slice(0, 200) || 'comprobante' : null,
        fileType: type,
        file: file ? new Uint8Array(file.buffer) : null,
        submittedBy: auth.userId,
      },
      include: reportInclude,
      omit: { file: true },
    });
    await this.audit.record({
      entity: 'payment_report',
      entityId: row.id,
      action: 'submit',
      after: { personId: body.personId, amountCents: body.amountCents, method: method.name },
    });
    return toReport(row as ReportWith);
  }

  /** The account's own record: the member, or for a guardian the guardian's record. */
  private async ownRecord(auth: AuthContext) {
    const row = await this.db.tx.person.findFirst({
      where: { gymId: auth.gymId!, userId: auth.userId },
    });
    if (!row) throw notFound();
    return row;
  }

  async profile(auth: AuthContext): Promise<Profile> {
    const p = await this.ownRecord(auth);
    return { firstName: p.firstName, lastName: p.lastName, email: p.email, phone: p.phone };
  }

  /** Contact details on the record and on the login together: one e-mail per member. */
  async saveProfile(auth: AuthContext, body: z.output<typeof profileSchema>): Promise<Profile> {
    const tx = this.db.tx;
    const p = await this.ownRecord(auth);
    const data = {
      firstName: body.firstName,
      lastName: body.lastName,
      email: body.email,
      phone: body.phone,
    };
    await tx.person.update({ where: { id: p.id }, data });
    try {
      // Own row: the self RLS policy allows it, no definer function needed.
      await tx.userAccount.update({
        where: { id: auth.userId },
        data: { email: body.email, displayName: `${body.firstName} ${body.lastName}` },
      });
    } catch (e) {
      if (String(e).includes('Unique constraint')) throw conflict('portal.account_in_use');
      throw e;
    }
    await this.audit.record({
      entity: 'person',
      entityId: p.id,
      action: 'profile_update',
      before: { firstName: p.firstName, lastName: p.lastName, email: p.email, phone: p.phone },
      after: data,
    });
    return this.profile(auth);
  }

  async list(gymId: string, status: string): Promise<ReportRow[]> {
    const rows = await this.db.tx.paymentReport.findMany({
      where: { gymId, ...(status === 'all' ? {} : { status: 'pending' }) },
      include: reportInclude,
      omit: { file: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map((r) => toReport(r as ReportWith));
  }

  /** The desk, or the member who owns it. */
  async file(auth: AuthContext, id: string) {
    const row = await this.db.tx.paymentReport.findFirst({ where: { id, gymId: auth.gymId! } });
    if (!row) throw notFound();
    const desk = auth.roles.some((r) => r === 'admin' || r === 'reception');
    if (!desk && !(await this.myPeople(auth)).some((p) => p.id === row.personId)) throw notFound();
    return row;
  }

  async approve(auth: AuthContext, id: string) {
    const tx = this.db.tx;
    const report = await tx.paymentReport.findFirst({ where: { id, gymId: auth.gymId! } });
    if (!report) throw notFound();
    if (report.status !== 'pending') throw conflict('portal.already_reviewed');
    // A report from a member without a plan is a one-off ("other") until a plan exists.
    const person = await tx.person.findFirst({
      where: { id: report.personId, gymId: auth.gymId! },
    });
    const payment = await this.payments.recordFor(
      auth.gymId!,
      auth.userId,
      {
        personId: report.personId,
        methodId: report.methodId,
        amountCents: report.amountCents,
        concept: person?.planId ? 'membership' : 'other',
      },
      'portal',
    );
    await tx.paymentReport.update({
      where: { id },
      data: {
        status: 'approved',
        reviewedBy: auth.userId,
        reviewedAt: new Date(),
        paymentId: payment.id,
      },
    });
    await this.audit.record({
      entity: 'payment_report',
      entityId: id,
      action: 'approve',
      after: { paymentId: payment.id },
    });
    await this.notifyDecision(auth.gymId!, report, true);
  }

  async reject(auth: AuthContext, id: string, reason: string) {
    const tx = this.db.tx;
    const report = await tx.paymentReport.findFirst({ where: { id, gymId: auth.gymId! } });
    if (!report) throw notFound();
    if (report.status !== 'pending') throw conflict('portal.already_reviewed');
    await tx.paymentReport.update({
      where: { id },
      data: {
        status: 'rejected',
        reviewedBy: auth.userId,
        reviewedAt: new Date(),
        reviewNote: reason,
      },
    });
    await this.audit.record({
      entity: 'payment_report',
      entityId: id,
      action: 'reject',
      after: { reason },
    });
    await this.notifyDecision(auth.gymId!, report, false, reason);
  }
}

@Controller()
export class PortalController {
  constructor(private readonly portal: PortalService) {}

  @Get('portal')
  @Roles('member')
  view(@Auth() auth: AuthContext) {
    return this.portal.view(auth);
  }

  @Post('portal/reports')
  @Roles('member')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES, files: 1 } }))
  report(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(reportPaymentSchema)) body: z.output<typeof reportPaymentSchema>,
    @UploadedFile() file: UploadedReceipt | undefined,
  ) {
    return this.portal.report(auth, body, file);
  }

  @Get('portal/profile')
  @Roles('member')
  profile(@Auth() auth: AuthContext) {
    return this.portal.profile(auth);
  }

  @Put('portal/profile')
  @Roles('member')
  saveProfile(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(profileSchema)) body: z.output<typeof profileSchema>,
  ) {
    return this.portal.saveProfile(auth, body);
  }

  @Get('payment-reports')
  @Roles('admin', 'reception')
  list(@Auth() auth: AuthContext, @Query('status') status = 'pending') {
    return this.portal.list(auth.gymId!, status);
  }

  @Get('payment-reports/:id/file')
  @Roles('admin', 'reception', 'member')
  async file(
    @Auth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Res() res: Response,
  ) {
    const row = await this.portal.file(auth, id);
    // Cash reports may carry no receipt.
    if (!row.file || !row.fileType) throw notFound();
    res.setHeader('Content-Type', row.fileType);
    // inline so the phone previews it; the sniffed type plus nosniff keeps that safe.
    res.setHeader('Content-Disposition', `inline; filename="receipt"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; sandbox");
    res.end(Buffer.from(row.file));
  }

  @Post('payment-reports/:id/approve')
  @Roles('admin', 'reception')
  approve(@Auth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.portal.approve(auth, id);
  }

  @Post('payment-reports/:id/reject')
  @Roles('admin', 'reception')
  reject(
    @Auth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(rejectReportSchema)) body: { reason: string },
  ) {
    return this.portal.reject(auth, id, body.reason);
  }
}

@Module({
  imports: [PaymentsModule],
  controllers: [PortalController],
  providers: [PortalService],
})
export class PortalModule {}
