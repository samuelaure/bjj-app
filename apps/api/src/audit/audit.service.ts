import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { DbService } from '../db/db.service.js';

export interface AuditEntry {
  entity: string;
  entityId: string;
  action: string;
  before?: unknown;
  after?: unknown;
}

/**
 * Writes into the current request's transaction, so the audit row commits or rolls back together
 * with the change it describes — an audit log written separately can record changes that never
 * happened, or miss ones that did.
 *
 * Never call this for anonymous ratings/suggestions (Release 6): the actor would deanonymise them.
 */
@Injectable()
export class AuditService {
  constructor(private readonly db: DbService) {}

  async record(entry: AuditEntry): Promise<void> {
    const { gymId, userId } = this.db.context;
    if (!gymId) throw new Error('Audit entries need a gym context');
    await this.db.tx.auditLog.create({
      data: {
        gymId,
        actorUserId: userId,
        entity: entry.entity,
        entityId: entry.entityId,
        action: entry.action,
        before: toJson(entry.before),
        after: toJson(entry.after),
      },
    });
  }

  /** Same as `record` for many rows in one statement (bulk import). */
  async recordMany(entries: AuditEntry[]): Promise<void> {
    const { gymId, userId } = this.db.context;
    if (!gymId) throw new Error('Audit entries need a gym context');
    if (entries.length === 0) return;
    await this.db.tx.auditLog.createMany({
      data: entries.map((entry) => ({
        gymId,
        actorUserId: userId,
        entity: entry.entity,
        entityId: entry.entityId,
        action: entry.action,
        before: toJson(entry.before),
        after: toJson(entry.after),
      })),
    });
  }
}

function toJson(value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return value === undefined || value === null
    ? Prisma.DbNull
    : (JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue);
}
