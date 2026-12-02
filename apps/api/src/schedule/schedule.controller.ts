import { randomBytes } from 'node:crypto';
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
  Put,
} from '@nestjs/common';
import {
  checkinSchema,
  intentSchema,
  timetableInputSchema,
  type TimetableClass,
  type TimetableInput,
  type CheckinCodeResponse,
  type CheckinResult,
  type ClassAudience,
  type IntentInput,
  type ScheduleWeek,
} from '@bjj/shared';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { ApiError, notFound } from '../common/errors.js';
import { fromDbDate, gymDay, gymMinuteOfDay, toDbDate, weekdayOf } from '../common/gym-clock.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';
import type { Tx } from '../db/db.service.js';

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const fits = (audience: string, kind: string) =>
  (audience as ClassAudience) === 'all' || (audience === 'kids') === (kind === 'kid');

/** QR codes live 3 minutes; the reception screen asks for a fresh one every minute. */
const CODE_TTL_MS = 3 * 60_000;
const CODE_REFRESH_MS = 60_000;
/** Check-in opens this long before a class starts and stays open until it ends. */
const CHECKIN_EARLY_MIN = 30;

/**
 * The people a portal account answers for: the person linked to it (a member), or the kids of
 * the guardian linked to it. Shared by every member-facing route here and in the portal.
 */
export async function peopleOf(tx: Tx, gymId: string, userId: string) {
  const linked = await tx.person.findFirst({ where: { gymId, userId } });
  if (!linked) return [];
  return tx.person.findMany({
    where:
      linked.kind === 'guardian'
        ? { gymId, guardianId: linked.id, archivedAt: null }
        : { gymId, id: linked.id, archivedAt: null },
    orderBy: { firstName: 'asc' },
  });
}

@Injectable()
export class ScheduleService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  private async gym(gymId: string) {
    return this.db.tx.gym.findUniqueOrThrow({ where: { id: gymId } });
  }

  async week(auth: AuthContext): Promise<ScheduleWeek> {
    const tx = this.db.tx;
    const gymId = auth.gymId!;
    const today = gymDay((await this.gym(gymId)).timezone).date;
    const schedules = await tx.classSchedule.findMany({
      where: { gymId, active: true },
      include: { instructor: true },
      orderBy: { startMinute: 'asc' },
    });
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(today, i);
      const weekday = weekdayOf(date);
      return {
        date,
        weekday,
        classes: schedules
          .filter((s) => s.weekday === weekday)
          .map((s) => ({
            scheduleId: s.id,
            name: s.name,
            audience: s.audience as ClassAudience,
            startMinute: s.startMinute,
            endMinute: s.endMinute,
            instructorName: s.instructor?.displayName ?? null,
            capacity: s.capacity,
          })),
      };
    });
    const people = auth.roles.includes('member') ? await peopleOf(tx, gymId, auth.userId) : [];
    const intents = people.length
      ? await tx.classIntent.findMany({
          where: {
            gymId,
            going: true,
            personId: { in: people.map((p) => p.id) },
            classDate: { gte: toDbDate(today) },
          },
        })
      : [];
    return {
      days,
      people: people.map((p) => ({
        personId: p.id,
        firstName: p.firstName,
        kind: p.kind as 'adult' | 'kid',
      })),
      intents: intents.map((i) => ({
        scheduleId: i.scheduleId,
        date: fromDbDate(i.classDate),
        personId: i.personId,
      })),
    };
  }

  /** "I'm coming" (or not) to a class in the next 7 days. Never counts as attendance. */
  async setIntent(auth: AuthContext, input: IntentInput): Promise<void> {
    const tx = this.db.tx;
    const gymId = auth.gymId!;
    const today = gymDay((await this.gym(gymId)).timezone).date;
    if (input.date < today || input.date > addDays(today, 6)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'schedule.out_of_range');
    }
    const person = (await peopleOf(tx, gymId, auth.userId)).find((p) => p.id === input.personId);
    const schedule = await tx.classSchedule.findFirst({
      where: { id: input.scheduleId, gymId, active: true },
    });
    if (!person || !schedule || schedule.weekday !== weekdayOf(input.date)) throw notFound();
    if (!fits(schedule.audience, person.kind)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'schedule.wrong_audience');
    }
    const classDate = toDbDate(input.date);
    await tx.classIntent.upsert({
      where: {
        scheduleId_personId_classDate: { scheduleId: schedule.id, personId: person.id, classDate },
      },
      create: {
        gymId,
        scheduleId: schedule.id,
        personId: person.id,
        classDate,
        going: input.going,
      },
      update: { going: input.going },
    });
  }

  async timetable(gymId: string): Promise<TimetableClass[]> {
    const rows = await this.db.tx.classSchedule.findMany({
      where: { gymId },
      include: { instructor: true },
      orderBy: [{ active: 'desc' }, { weekday: 'asc' }, { startMinute: 'asc' }],
    });
    return rows.map((s) => ({
      id: s.id,
      name: s.name,
      audience: s.audience as ClassAudience,
      weekday: s.weekday,
      startMinute: s.startMinute,
      endMinute: s.endMinute,
      instructorId: s.instructorId,
      instructorName: s.instructor?.displayName ?? null,
      capacity: s.capacity,
      active: s.active,
    }));
  }

  /**
   * Create or edit a class. The instructor must be one of this gym's staff (any staff role: an
   * owner who teaches is often admin only). Editing keeps the row, so past attendance stays
   * attached to it; removing sets active = false for the same reason.
   */
  async saveClass(gymId: string, id: string | null, input: TimetableInput) {
    const tx = this.db.tx;
    if (input.instructorId) {
      const staff = await tx.gymRoleAssignment.findFirst({
        where: {
          gymId,
          userId: input.instructorId,
          role: { in: ['admin', 'reception', 'instructor'] },
        },
      });
      if (!staff) throw new ApiError(HttpStatus.BAD_REQUEST, 'schedule.invalid_instructor');
    }
    const before = id ? await tx.classSchedule.findFirst({ where: { id, gymId } }) : null;
    if (id && !before) throw notFound();
    const row = id
      ? await tx.classSchedule.update({ where: { id }, data: { ...input, active: true } })
      : await tx.classSchedule.create({ data: { gymId, ...input } });
    await this.audit.record({
      entity: 'class_schedule',
      entityId: row.id,
      action: id ? 'update' : 'create',
      before: before ?? undefined,
      after: input,
    });
  }

  async removeClass(gymId: string, id: string) {
    const tx = this.db.tx;
    const row = await tx.classSchedule.findFirst({ where: { id, gymId } });
    if (!row) throw notFound();
    await tx.classSchedule.update({ where: { id }, data: { active: false } });
    await this.audit.record({ entity: 'class_schedule', entityId: id, action: 'remove' });
  }

  /** The current reception code; a new one once the latest is a minute old. */
  async code(gymId: string): Promise<CheckinCodeResponse> {
    const tx = this.db.tx;
    const latest = await tx.checkinCode.findFirst({
      where: { gymId },
      orderBy: { createdAt: 'desc' },
    });
    const now = Date.now();
    const row =
      latest && now - latest.createdAt.getTime() < CODE_REFRESH_MS
        ? latest
        : await tx.checkinCode.create({
            data: {
              gymId,
              code: randomBytes(12).toString('base64url'),
              expiresAt: new Date(now + CODE_TTL_MS),
            },
          });
    return { code: row.code, expiresAt: row.expiresAt.toISOString() };
  }

  /**
   * A member scanned the reception QR: mark them present in the class running now (from 30 min
   * before it starts until it ends) that fits them. A guardian picks which kid.
   */
  async checkin(auth: AuthContext, input: z.output<typeof checkinSchema>): Promise<CheckinResult> {
    const tx = this.db.tx;
    const gymId = auth.gymId!;
    const code = await tx.checkinCode.findFirst({ where: { gymId, code: input.code } });
    if (!code || code.expiresAt.getTime() < Date.now()) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'checkin.expired');
    }
    const people = await peopleOf(tx, gymId, auth.userId);
    const person = input.personId
      ? people.find((p) => p.id === input.personId)
      : people.length === 1
        ? people[0]
        : undefined;
    if (!person) {
      if (!input.personId && people.length > 1) {
        throw new ApiError(HttpStatus.BAD_REQUEST, 'checkin.choose_person');
      }
      throw notFound();
    }
    const gym = await this.gym(gymId);
    const today = gymDay(gym.timezone);
    const minute = gymMinuteOfDay(gym.timezone);
    const running = (
      await tx.classSchedule.findMany({
        where: {
          gymId,
          active: true,
          weekday: today.weekday,
          startMinute: { lte: minute + CHECKIN_EARLY_MIN },
          endMinute: { gte: minute },
        },
        orderBy: { startMinute: 'asc' },
      })
    ).filter((s) => fits(s.audience, person.kind));
    const cls = running[0];
    if (!cls) throw new ApiError(HttpStatus.NOT_FOUND, 'checkin.no_class');
    const classDate = toDbDate(today.date);
    const row = await tx.attendance.upsert({
      where: {
        scheduleId_personId_classDate: { scheduleId: cls.id, personId: person.id, classDate },
      },
      create: {
        gymId,
        scheduleId: cls.id,
        personId: person.id,
        classDate,
        present: true,
        source: 'qr',
        markedBy: auth.userId,
      },
      // Already marked by the desk: leave the desk's mark (and its source) alone.
      update: {},
    });
    await this.audit.record({
      entity: 'attendance',
      entityId: row.id,
      action: 'checkin',
      after: { scheduleId: cls.id, personId: person.id, date: today.date },
    });
    return { className: cls.name, firstName: person.firstName };
  }
}

@Controller()
export class ScheduleController {
  constructor(private readonly schedule: ScheduleService) {}

  @Get('schedule')
  @Roles('admin', 'reception', 'instructor', 'member')
  week(@Auth() auth: AuthContext) {
    return this.schedule.week(auth);
  }

  @Put('schedule/intent')
  @HttpCode(204)
  @Roles('member')
  intent(@Auth() auth: AuthContext, @Body(new ZodPipe(intentSchema)) body: IntentInput) {
    return this.schedule.setIntent(auth, body);
  }

  @Get('timetable')
  @Roles('admin')
  timetable(@Auth() auth: AuthContext) {
    return this.schedule.timetable(auth.gymId!);
  }

  @Post('timetable')
  @HttpCode(204)
  @Roles('admin')
  createClass(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(timetableInputSchema)) body: TimetableInput,
  ) {
    return this.schedule.saveClass(auth.gymId!, null, body);
  }

  @Put('timetable/:id')
  @HttpCode(204)
  @Roles('admin')
  updateClass(
    @Auth() auth: AuthContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(timetableInputSchema)) body: TimetableInput,
  ) {
    return this.schedule.saveClass(auth.gymId!, id, body);
  }

  @Post('timetable/:id/remove')
  @HttpCode(204)
  @Roles('admin')
  removeClass(@Auth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.schedule.removeClass(auth.gymId!, id);
  }

  @Get('checkin/code')
  @Roles('admin', 'reception')
  code(@Auth() auth: AuthContext) {
    return this.schedule.code(auth.gymId!);
  }

  @Post('checkin')
  @HttpCode(200)
  @Roles('member')
  checkin(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(checkinSchema)) body: z.output<typeof checkinSchema>,
  ) {
    return this.schedule.checkin(auth, body);
  }
}

@Module({ controllers: [ScheduleController], providers: [ScheduleService] })
export class ScheduleModule {}
