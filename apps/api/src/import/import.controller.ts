import { createHash, randomUUID } from 'node:crypto';
import { Body, Controller, HttpCode, HttpStatus, Injectable, Module, Post } from '@nestjs/common';
import {
  importRequestSchema,
  mapHeader,
  MAX_IMPORT_ROWS,
  parseCsv,
  personKey,
  validateRow,
  type ImportDraft,
  type ImportPreview,
  type ImportPreviewRow,
  type ImportRequest,
  type ImportResult,
} from '@bjj/shared';
import { AuditService, type AuditEntry } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { ApiError, conflict } from '../common/errors.js';
import { fromDbDate, monthStart, toDbDate } from '../common/gym-clock.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';
import { PaymentsModule, PaymentsService } from '../payments/payments.controller.js';

type Analysed = ImportPreview & {
  /** Rows to create, with the plan resolved (only when nothing in the file is an error). */
  toCreate: Array<{ line: number; draft: ImportDraft; planId: string | null }>;
  today: string;
};

/**
 * Members from the gym's paper notebook, as a CSV (docs/plan-2026-12-09.md). Preview and confirm
 * run the same analysis; confirm never trusts what the preview returned. Idempotent by design: a
 * member who already exists — same name, and same birth date when both have one — is skipped, so
 * the same file imported twice creates nothing the second time. Everything runs in the request
 * transaction as the RLS-restricted role: one gym, all or nothing.
 */
@Injectable()
export class ImportService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly payments: PaymentsService,
  ) {}

  async preview(gymId: string, req: ImportRequest): Promise<ImportPreview> {
    const a = await this.analyse(gymId, req.csv);
    return {
      fileHash: a.fileHash,
      importedBefore: a.importedBefore,
      unknownColumns: a.unknownColumns,
      missingColumns: a.missingColumns,
      fileError: a.fileError,
      counts: a.counts,
      rows: a.rows,
    };
  }

  async commit(auth: AuthContext, req: ImportRequest): Promise<ImportResult> {
    const gymId = auth.gymId!;
    const tx = this.db.tx;
    const a = await this.analyse(gymId, req.csv);
    if (req.fileHash && req.fileHash !== a.fileHash) throw conflict('import.file_changed');
    if (a.fileError || a.counts.error > 0) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'import.has_errors');
    }

    const importId = randomUUID();
    const audit: AuditEntry[] = [];
    const tag = (line: number) => ({ importId, fileName: req.fileName, line });

    // Guardians: siblings in the file share one; an existing guardian with the same name is
    // reused (preferring one with the same phone or e-mail) rather than duplicated.
    const guardians = await tx.person.findMany({
      where: { gymId, kind: 'guardian' },
      select: { id: true, firstName: true, lastName: true, phone: true, email: true },
      orderBy: { createdAt: 'asc' },
    });
    const guardianIds = new Map<string, string>();
    let guardiansCreated = 0;
    const guardianFor = async (g: NonNullable<ImportDraft['guardian']>, line: number) => {
      const key = personKey(g.firstName, g.lastName);
      const known = guardianIds.get(key);
      if (known) return known;
      const same = guardians.filter((x) => personKey(x.firstName, x.lastName) === key);
      const match =
        same.find((x) => (g.phone && x.phone === g.phone) || (g.email && x.email === g.email)) ??
        same[0];
      let id = match?.id;
      if (!id) {
        id = (
          await tx.person.create({
            data: {
              gymId,
              kind: 'guardian',
              firstName: g.firstName,
              lastName: g.lastName,
              phone: g.phone,
              email: g.email,
            },
          })
        ).id;
        guardiansCreated++;
        audit.push({ entity: 'person', entityId: id, action: 'import', after: tag(line) });
      }
      guardianIds.set(key, id);
      return id;
    };

    const openings: Array<{ personId: string; month: string }> = [];
    for (const { line, draft: d, planId } of a.toCreate) {
      const guardianId = d.kind === 'kid' ? await guardianFor(d.guardian!, line) : null;
      const joinedOn = d.joinedOn ?? a.today;
      const row = await tx.person.create({
        data: {
          gymId,
          kind: d.kind,
          firstName: d.firstName,
          lastName: d.lastName,
          phone: d.phone,
          email: d.email,
          birthDate: d.birthDate ? toDbDate(d.birthDate) : null,
          belt: d.belt,
          stripes: d.stripes,
          planId,
          billingDay: planId ? (d.billingDay ?? Math.min(28, Number(joinedOn.slice(8)))) : null,
          joinedOn: toDbDate(joinedOn),
          planStartedOn: planId ? toDbDate(joinedOn) : null,
          guardianId,
        },
      });
      audit.push({
        entity: 'person',
        entityId: row.id,
        action: 'import',
        after: { ...tag(line), paidThrough: d.paidThrough },
      });
      if (d.paidThrough) openings.push({ personId: row.id, month: d.paidThrough });
    }

    // "Paid up to" per the notebook: that month counts as covered, so billing starts with the
    // next one and the months before are not owed (billingOf counts from the earliest cover).
    if (openings.length > 0) {
      await tx.membershipAdjustment.createMany({
        data: openings.map((o) => ({
          gymId,
          personId: o.personId,
          kind: 'opening',
          period: monthStart(o.month),
          months: 1,
          reason: 'import',
          createdBy: auth.userId,
        })),
      });
    }

    const result: ImportResult = {
      importId,
      created: a.toCreate.length,
      skipped: a.counts.existing,
      guardiansCreated,
    };
    audit.push({
      entity: 'member_import',
      entityId: importId,
      action: 'import',
      after: { fileName: req.fileName, fileHash: a.fileHash, ...result },
    });
    await this.audit.recordMany(audit);
    return result;
  }

  private async analyse(gymId: string, csv: string): Promise<Analysed> {
    const tx = this.db.tx;
    const fileHash = createHash('sha256').update(csv, 'utf8').digest('hex');
    const today = (await this.payments.today(gymId)).date;
    const before = await tx.auditLog.findFirst({
      where: { gymId, entity: 'member_import', after: { path: ['fileHash'], equals: fileHash } },
      orderBy: { at: 'desc' },
    });
    const empty = (fileError: string, extra: Partial<ImportPreview> = {}): Analysed => ({
      fileHash,
      importedBefore: before?.at.toISOString() ?? null,
      unknownColumns: [],
      missingColumns: [],
      fileError,
      counts: { new: 0, existing: 0, error: 0 },
      rows: [],
      toCreate: [],
      today,
      ...extra,
    });

    const table = parseCsv(csv);
    if (table.length === 0) return empty('empty');
    const header = mapHeader(table[0]!);
    const columns = { unknownColumns: header.unknown, missingColumns: header.missing };
    if (header.missing.length > 0) return empty('missing_columns', columns);
    const data = table.slice(1);
    if (data.length === 0) return empty('no_rows', columns);
    if (data.length > MAX_IMPORT_ROWS) return empty('too_many_rows', columns);

    const [plans, people] = await Promise.all([
      tx.membershipPlan.findMany({ where: { gymId, active: true } }),
      // Archived members too: someone who left and appears in the old notebook is not new.
      tx.person.findMany({
        where: { gymId, kind: { in: ['adult', 'kid'] } },
        select: { id: true, firstName: true, lastName: true, birthDate: true },
      }),
    ]);
    const planByName = new Map(plans.map((p) => [personKey(p.name, ''), p]));
    const existing = new Map<string, Array<{ id: string; birthDate: string | null }>>();
    for (const p of people) {
      const key = personKey(p.firstName, p.lastName);
      existing.set(key, [
        ...(existing.get(key) ?? []),
        { id: p.id, birthDate: p.birthDate ? fromDbDate(p.birthDate) : null },
      ]);
    }
    // Same name is the same person unless both birth dates are known and differ (namesakes).
    const sameAs = (a: string | null, b: string | null) => !a || !b || a === b;

    const seen = new Map<string, Array<{ line: number; birthDate: string | null }>>();
    const rows: ImportPreviewRow[] = [];
    const toCreate: Analysed['toCreate'] = [];
    data.forEach((cells, i) => {
      const line = i + 2;
      const { draft, errors, warnings } = validateRow(cells, header, today);
      let plan: (typeof plans)[number] | undefined;
      let existingId: string | null = null;
      if (draft) {
        if (draft.planName) {
          plan = planByName.get(personKey(draft.planName, ''));
          if (!plan) errors.push({ field: 'plan', code: 'unknown_plan' });
        }
        const key = personKey(draft.firstName, draft.lastName);
        const twin = seen.get(key)?.find((x) => sameAs(x.birthDate, draft.birthDate));
        if (twin) errors.push({ field: null, code: 'duplicate_in_file' });
        seen.set(key, [...(seen.get(key) ?? []), { line, birthDate: draft.birthDate }]);
        existingId =
          existing.get(key)?.find((x) => sameAs(x.birthDate, draft.birthDate))?.id ?? null;
      }
      const status = errors.length > 0 || !draft ? 'error' : existingId ? 'existing' : 'new';
      const name = draft
        ? `${draft.firstName} ${draft.lastName}`
        : [cells[header.index.nombre!], cells[header.index.apellidos!]]
            .map((x) => x?.trim() ?? '')
            .join(' ')
            .trim();
      rows.push({
        line,
        status,
        name,
        kind: draft?.kind ?? null,
        belt: draft?.belt ?? null,
        stripes: draft?.stripes ?? 0,
        planName: plan?.name ?? draft?.planName ?? null,
        paidThrough: draft?.paidThrough ?? null,
        guardianName: draft?.guardian
          ? `${draft.guardian.firstName} ${draft.guardian.lastName}`
          : null,
        existingId: status === 'existing' ? existingId : null,
        errors,
        warnings: status === 'existing' ? [] : warnings,
      });
      if (status === 'new') toCreate.push({ line, draft: draft!, planId: plan?.id ?? null });
    });

    const count = (s: ImportPreviewRow['status']) => rows.filter((r) => r.status === s).length;
    return {
      fileHash,
      importedBefore: before?.at.toISOString() ?? null,
      ...columns,
      fileError: null,
      counts: { new: count('new'), existing: count('existing'), error: count('error') },
      rows,
      toCreate,
      today,
    };
  }
}

// Admin only: a bulk change to the roster is the owner's call, not the desk's.
@Controller('members/import')
export class ImportController {
  constructor(private readonly imports: ImportService) {}

  @Post('preview')
  @HttpCode(200)
  @Roles('admin')
  preview(@Auth() auth: AuthContext, @Body(new ZodPipe(importRequestSchema)) body: ImportRequest) {
    return this.imports.preview(auth.gymId!, body);
  }

  @Post()
  @Roles('admin')
  commit(@Auth() auth: AuthContext, @Body(new ZodPipe(importRequestSchema)) body: ImportRequest) {
    return this.imports.commit(auth, body);
  }
}

@Module({ imports: [PaymentsModule], controllers: [ImportController], providers: [ImportService] })
export class ImportModule {}
