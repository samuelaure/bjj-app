import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { from, lastValueFrom, type Observable } from 'rxjs';
import { DbService } from './db.service.js';

/**
 * Runs every authenticated handler inside one DB transaction carrying the session's gym and user.
 * The gym comes only from the session — never from a URL or body — so a client cannot ask for
 * another tenant's context. If the handler throws, everything it wrote (including audit rows)
 * rolls back.
 *
 * Public routes (login, health) get no context; their services open one explicitly when needed.
 */
@Injectable()
export class DbContextInterceptor implements NestInterceptor {
  constructor(private readonly db: DbService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const auth = context.switchToHttp().getRequest<Request>().auth;
    if (!auth) return next.handle();
    // next.handle() is cold: the handler runs on subscription, which lastValueFrom performs
    // inside db.run — so the handler executes within the AsyncLocalStorage context.
    return from(
      this.db.run({ gymId: auth.gymId, userId: auth.userId }, () =>
        lastValueFrom(next.handle(), { defaultValue: undefined }),
      ),
    );
  }
}
