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
import { Throttle } from '@nestjs/throttler';
import {
  feedbackSchema,
  type FeedbackInput,
  type FeedbackItem,
  type FeedbackRecipient,
} from '@bjj/shared';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { ApiError, notFound } from '../common/errors.js';
import { gymDay, toDbDate, fromDbDate } from '../common/gym-clock.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';

/**
 * Comments and suggestions. Deliberately NOT audited (AuditService is never called here, for
 * identified messages either — one code path, so an anonymous one can't slip into the log by a
 * branch mistake). Anonymity also relies on the table: random-UUID id and a date with no time.
 * Neither the API nor nau-gateway logs requests (checked 2026-12-02); keep it that way, or
 * exclude this route, if request logging is ever added.
 */
@Injectable()
export class FeedbackService {
  constructor(private readonly db: DbService) {}

  async recipients(gymId: string): Promise<FeedbackRecipient[]> {
    const roles = await this.db.tx.gymRoleAssignment.findMany({
      where: { gymId, role: 'instructor' },
      include: { user: true },
    });
    return [
      { id: 'gym', name: null },
      ...roles
        .map((r) => ({ id: r.userId, name: r.user.displayName }))
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    ];
  }

  async send(auth: AuthContext, input: FeedbackInput) {
    const gymId = auth.gymId!;
    const tx = this.db.tx;
    if (input.to !== 'gym') {
      const instructor = await tx.gymRoleAssignment.findFirst({
        where: { gymId, userId: input.to, role: 'instructor' },
      });
      if (!instructor) throw new ApiError(HttpStatus.BAD_REQUEST, 'feedback.invalid_recipient');
    }
    let authorPersonId: string | null = null;
    if (!input.anonymous) {
      const self = await tx.person.findFirst({ where: { gymId, userId: auth.userId } });
      if (!self) throw notFound();
      authorPersonId = self.id;
    }
    const gym = await tx.gym.findUniqueOrThrow({ where: { id: gymId } });
    await tx.feedback.create({
      data: {
        gymId,
        recipientUserId: input.to === 'gym' ? null : input.to,
        authorPersonId,
        body: input.body,
        createdOn: toDbDate(gymDay(gym.timezone).date),
      },
    });
  }

  /** Admin: the gym's inbox. Instructors (and admins who teach): messages addressed to them. */
  async inbox(auth: AuthContext): Promise<FeedbackItem[]> {
    const gymId = auth.gymId!;
    const admin = auth.roles.includes('admin');
    const rows = await this.db.tx.feedback.findMany({
      where: {
        gymId,
        OR: [{ recipientUserId: auth.userId }, ...(admin ? [{ recipientUserId: null }] : [])],
      },
      include: { author: true },
      orderBy: { createdOn: 'desc' },
      take: 300,
    });
    return rows.map((f) => ({
      id: f.id,
      to: f.recipientUserId ? 'me' : 'gym',
      body: f.body,
      authorName: f.author ? `${f.author.firstName} ${f.author.lastName}` : null,
      createdOn: fromDbDate(f.createdOn),
      read: f.readAt !== null,
    }));
  }

  async markRead(auth: AuthContext, id: string) {
    const gymId = auth.gymId!;
    const tx = this.db.tx;
    const f = await tx.feedback.findFirst({ where: { id, gymId } });
    const mine =
      f &&
      (f.recipientUserId === auth.userId || (!f.recipientUserId && auth.roles.includes('admin')));
    if (!mine) throw notFound();
    const gym = await tx.gym.findUniqueOrThrow({ where: { id: gymId } });
    await tx.feedback.update({
      where: { id },
      data: { readAt: toDbDate(gymDay(gym.timezone).date) },
    });
  }
}

@Controller()
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get('portal/feedback/recipients')
  @Roles('member')
  recipients(@Auth() auth: AuthContext) {
    return this.feedback.recipients(auth.gymId!);
  }

  @Post('portal/feedback')
  @HttpCode(204)
  @Roles('member')
  // In-memory per-IP limit: nothing about the sender is persisted by it.
  @Throttle({ default: { limit: 10, ttl: 60 * 60_000 } })
  send(@Auth() auth: AuthContext, @Body(new ZodPipe(feedbackSchema)) body: FeedbackInput) {
    return this.feedback.send(auth, body);
  }

  @Get('feedback')
  @Roles('admin', 'instructor')
  inbox(@Auth() auth: AuthContext) {
    return this.feedback.inbox(auth);
  }

  @Post('feedback/:id/read')
  @HttpCode(204)
  @Roles('admin', 'instructor')
  markRead(@Auth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.feedback.markRead(auth, id);
  }
}

@Module({ controllers: [FeedbackController], providers: [FeedbackService] })
export class FeedbackModule {}
