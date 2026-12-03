import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from './prisma.service.js';

export type Tx = Prisma.TransactionClient;

export interface DbContext {
  gymId: string | null;
  userId: string | null;
}

interface Store extends DbContext {
  tx: Tx;
}

const storage = new AsyncLocalStorage<Store>();

/**
 * The only way application code should reach tenant data.
 *
 * `run` opens a transaction, sets the RLS context with set_config(..., is_local = true) and makes
 * that transaction available as `db.tx` to everything called inside it. is_local scopes the
 * settings to the transaction, so a pooled connection can never carry one request's gym into the
 * next — the reason this is a transaction per request rather than a session-level SET.
 *
 * Tried first: a Prisma client extension that wraps each individual query in its own
 * transaction + set_config. Rejected because a request's queries would then not share a
 * transaction (no atomic "change + audit row"), and it doubles round-trips per query.
 */
@Injectable()
export class DbService {
  constructor(private readonly prisma: PrismaService) {}

  async run<T>(ctx: DbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    if (storage.getStore()) {
      // A nested run would open a second connection with a different context while the outer
      // transaction is still open — confusing at best, a deadlock at worst.
      throw new Error('DbService.run called inside an existing DB context');
    }
    return this.prisma.$transaction(
      async (tx) => {
        await setContext(tx, ctx);
        return storage.run({ ...ctx, tx }, () => fn(tx));
      },
      // 15s: generous for a request; the default 5s is tight for CSV imports in Release 1.
      { maxWait: 5_000, timeout: 15_000 },
    );
  }

  /**
   * Like `run`, but reuses the current transaction when it already belongs to the same user and
   * either the same gym or the caller needs no gym (`gymId: null`). For services such as
   * AuthService.me that are called both from public routes (no context yet) and from
   * authenticated handlers (already inside the request's transaction).
   *
   * Reusing a context that has a gym where none was asked for only widens visibility to that
   * user's own current gym, which they are entitled to — never to another user or gym.
   */
  async join<T>(ctx: DbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    const store = storage.getStore();
    if (!store) return this.run(ctx, fn);
    if (store.userId === ctx.userId && (ctx.gymId === null || ctx.gymId === store.gymId)) {
      return fn(store.tx);
    }
    throw new Error('DbService.join: incompatible with the current DB context');
  }

  /** The current request's transaction. Throws outside a context, so no query can escape RLS context by accident. */
  get tx(): Tx {
    return this.store().tx;
  }

  /** Whether a DB context (request or run) is active — for code that runs both inside and out. */
  hasContext(): boolean {
    return storage.getStore() !== undefined;
  }

  get context(): DbContext {
    const { gymId, userId } = this.store();
    return { gymId, userId };
  }

  /**
   * Change the gym inside the current transaction. Only for the platform flow that creates a gym
   * and then has to write rows belonging to it in the same transaction.
   */
  async switchGym(gymId: string): Promise<void> {
    const store = this.store();
    store.gymId = gymId;
    await setContext(store.tx, store);
  }

  private store(): Store {
    const store = storage.getStore();
    if (!store) throw new Error('Database access outside a DB context (DbService.run)');
    return store;
  }
}

async function setContext(tx: Tx, ctx: DbContext): Promise<void> {
  await tx.$queryRaw`SELECT set_config('app.gym_id', ${ctx.gymId ?? ''}, true),
                            set_config('app.user_id', ${ctx.userId ?? ''}, true)`;
}
