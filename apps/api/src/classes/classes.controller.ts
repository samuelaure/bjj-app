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
  Query,
} from '@nestjs/common';
import {
  isoDateSchema,
  markAttendanceSchema,
  scanAttendanceSchema,
  type ScanAttendance,
  type ScanResult,
  type Belt,
  type ClassAudience,
  type ClassRoster,
  type ClassSession,
  type MarkAttendance,
  type MemberKind,
  type TodayClasses,
} from '@bjj/shared';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { Auth, Roles } from '../auth/decorators.js';
import { ApiError, notFound } from '../common/errors.js';
import { gymDay, toDbDate, weekdayOf } from '../common/gym-clock.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';
import type { ClassSchedule } from '../generated/prisma/client.js';

/** Which member kinds a class offers in its attendance list. */
const KINDS_FOR: Record<ClassAudience, MemberKind[]> = {
  adults: ['adult'],
  kids: ['kid'],
  all: ['adult', 'kid'],
};

@Injectable()
export class ClassesService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  /** The gym's classes for one date (default: today in the gym's time zone). */
  async day(gymId: string, date?: string): Promise<TodayClasses> {
    const today = await this.today(gymId);
    const d = date ?? today.date;
    this.assertNotFuture(d, today.date);
    const weekday = weekdayOf(d);
    const tx = this.db.tx;
    const schedules = await tx.classSchedule.findMany({
      where: { gymId, weekday, active: true },
      orderBy: { startMinute: 'asc' },
    });
    const counts = await tx.attendance.groupBy({
      by: ['scheduleId'],
      where: { gymId, classDate: toDbDate(d), present: true },
      _count: { _all: true },
    });
    const countBy = new Map(counts.map((c) => [c.scheduleId, c._count._all]));
    return {
      date: d,
      weekday,
      classes: schedules.map((s) => toSession(s, d, countBy.get(s.id) ?? 0)),
    };
  }

  async roster(gymId: string, scheduleId: string, date: string): Promise<ClassRoster> {
    const today = await this.today(gymId);
    this.assertNotFuture(date, today.date);
    const schedule = await this.findSchedule(gymId, scheduleId, date);
    const tx = this.db.tx;
    const [people, marks, intents] = await Promise.all([
      tx.person.findMany({
        where: {
          gymId,
          kind: { in: KINDS_FOR[schedule.audience as ClassAudience] },
          archivedAt: null,
        },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      }),
      tx.attendance.findMany({
        where: { gymId, scheduleId, classDate: toDbDate(date), present: true },
        select: { personId: true, source: true },
      }),
      tx.classIntent.findMany({
        where: { gymId, scheduleId, classDate: toDbDate(date), going: true },
        select: { personId: true },
      }),
    ]);
    const present = new Map(marks.map((m) => [m.personId, m.source as 'desk' | 'qr' | 'scan']));
    const intends = new Set(intents.map((i) => i.personId));
    return {
      session: toSession(schedule, date, present.size),
      entries: people.map((p) => ({
        personId: p.id,
        firstName: p.firstName,
        lastName: p.lastName,
        kind: p.kind as MemberKind,
        belt: p.belt as Belt,
        stripes: p.stripes,
        present: present.has(p.id),
        source: present.get(p.id) ?? null,
        intends: intends.has(p.id),
      })),
    };
  }

  /**
   * Idempotent: the client sends the state it wants, not a toggle, so a retried request after a
   * flaky mobile connection cannot flip the mark back.
   */
  async mark(
    auth: AuthContext,
    scheduleId: string,
    personId: string,
    input: MarkAttendance,
  ): Promise<void> {
    const gymId = auth.gymId!;
    const today = await this.today(gymId);
    this.assertNotFuture(input.date, today.date);
    await this.findSchedule(gymId, scheduleId, input.date);
    const tx = this.db.tx;
    const person = await tx.person.findFirst({
      where: { id: personId, gymId, kind: { in: ['adult', 'kid'] }, archivedAt: null },
    });
    if (!person) throw notFound();

    const classDate = toDbDate(input.date);
    const row = await tx.attendance.upsert({
      where: { scheduleId_personId_classDate: { scheduleId, personId, classDate } },
      create: {
        gymId,
        scheduleId,
        personId,
        classDate,
        present: input.present,
        markedBy: auth.userId,
      },
      // A desk mark (or unmark) takes over from a QR one: the instructor has the last word.
      update: { present: input.present, markedBy: auth.userId, source: 'desk' },
    });
    await this.audit.record({
      entity: 'attendance',
      entityId: row.id,
      action: input.present ? 'mark' : 'unmark',
      after: { scheduleId, personId, date: input.date },
    });
  }

  /**
   * The instructor scanned a member's personal QR from inside a class. Same record as a tap or a
   * reception scan (one per member, class and date); scanning twice just says "already here".
   */
  async scan(auth: AuthContext, scheduleId: string, input: ScanAttendance): Promise<ScanResult> {
    const gymId = auth.gymId!;
    const today = await this.today(gymId);
    this.assertNotFuture(input.date, today.date);
    const schedule = await this.findSchedule(gymId, scheduleId, input.date);
    const tx = this.db.tx;
    const person = await tx.person.findFirst({
      where: { gymId, checkinToken: input.token, kind: { in: ['adult', 'kid'] }, archivedAt: null },
    });
    if (!person) throw new ApiError(HttpStatus.NOT_FOUND, 'classes.unknown_code');
    if (!KINDS_FOR[schedule.audience as ClassAudience].includes(person.kind as MemberKind)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'schedule.wrong_audience');
    }
    const classDate = toDbDate(input.date);
    const key = { scheduleId_personId_classDate: { scheduleId, personId: person.id, classDate } };
    const existing = await tx.attendance.findUnique({ where: key });
    if (existing?.present) {
      return { firstName: person.firstName, lastName: person.lastName, already: true };
    }
    const row = await tx.attendance.upsert({
      where: key,
      create: {
        gymId,
        scheduleId,
        personId: person.id,
        classDate,
        present: true,
        source: 'scan',
        markedBy: auth.userId,
      },
      update: { present: true, source: 'scan', markedBy: auth.userId },
    });
    await this.audit.record({
      entity: 'attendance',
      entityId: row.id,
      action: 'scan',
      after: { scheduleId, personId: person.id, date: input.date },
    });
    return { firstName: person.firstName, lastName: person.lastName, already: false };
  }

  private async today(gymId: string) {
    const gym = await this.db.tx.gym.findUniqueOrThrow({ where: { id: gymId } });
    return gymDay(gym.timezone);
  }

  /** Past dates are allowed (fixing yesterday's list); future ones would be invented data. */
  private assertNotFuture(date: string, today: string) {
    if (date > today) throw new ApiError(HttpStatus.BAD_REQUEST, 'classes.future_date');
  }

  /** The schedule must exist, be active and actually run on that date's weekday. */
  private async findSchedule(gymId: string, id: string, date: string): Promise<ClassSchedule> {
    const s = await this.db.tx.classSchedule.findFirst({ where: { id, gymId, active: true } });
    if (!s || s.weekday !== weekdayOf(date)) throw notFound();
    return s;
  }
}

function toSession(s: ClassSchedule, date: string, presentCount: number): ClassSession {
  return {
    scheduleId: s.id,
    name: s.name,
    audience: s.audience as ClassAudience,
    startMinute: s.startMinute,
    endMinute: s.endMinute,
    date,
    presentCount,
  };
}

const optionalDate = new ZodPipe(isoDateSchema.optional());

@Controller('classes')
@Roles('admin', 'reception', 'instructor')
export class ClassesController {
  constructor(private readonly classes: ClassesService) {}

  @Get()
  day(@Auth() auth: AuthContext, @Query('date', optionalDate) date?: string) {
    return this.classes.day(auth.gymId!, date);
  }

  @Get(':scheduleId/roster')
  roster(
    @Auth() auth: AuthContext,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string,
    @Query('date', new ZodPipe(isoDateSchema)) date: string,
  ) {
    return this.classes.roster(auth.gymId!, scheduleId, date);
  }

  @Post(':scheduleId/scan')
  @HttpCode(200)
  scan(
    @Auth() auth: AuthContext,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string,
    @Body(new ZodPipe(scanAttendanceSchema)) body: ScanAttendance,
  ) {
    return this.classes.scan(auth, scheduleId, body);
  }

  @Put(':scheduleId/attendance/:personId')
  @HttpCode(204)
  mark(
    @Auth() auth: AuthContext,
    @Param('scheduleId', new ParseUUIDPipe()) scheduleId: string,
    @Param('personId', new ParseUUIDPipe()) personId: string,
    @Body(new ZodPipe(markAttendanceSchema)) body: MarkAttendance,
  ) {
    return this.classes.mark(auth, scheduleId, personId, body);
  }
}

@Module({ controllers: [ClassesController], providers: [ClassesService] })
export class ClassesModule {}
