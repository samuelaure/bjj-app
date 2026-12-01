import { z } from 'zod';
import type { Belt, MemberKind } from './members.js';

export const CLASS_AUDIENCES = ['adults', 'kids', 'all'] as const;
export type ClassAudience = (typeof CLASS_AUDIENCES)[number];

export const isoDateSchema = z.iso.date();
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export type ClassSession = {
  scheduleId: string;
  name: string;
  audience: ClassAudience;
  /** Minutes after midnight, gym time zone. */
  startMinute: number;
  endMinute: number;
  date: string;
  presentCount: number;
};

export type TodayClasses = {
  date: string;
  /** ISO weekday, 1 = Monday. */
  weekday: number;
  classes: ClassSession[];
};

export type RosterEntry = {
  personId: string;
  firstName: string;
  lastName: string;
  kind: MemberKind;
  belt: Belt;
  stripes: number;
  present: boolean;
  /** How the mark was made, when present: tapped at the desk or scanned at reception. */
  source: 'desk' | 'qr' | null;
  /** Said "I'm coming" beforehand (a heads-up, not attendance). */
  intends: boolean;
};

export type ClassRoster = {
  session: ClassSession;
  entries: RosterEntry[];
};

export const markAttendanceSchema = z.object({
  date: isoDateSchema,
  present: z.boolean(),
});
export type MarkAttendance = z.infer<typeof markAttendanceSchema>;

/** One week of the timetable from today, for everyone (members plan with it). */
export type WeekClass = {
  scheduleId: string;
  name: string;
  audience: ClassAudience;
  startMinute: number;
  endMinute: number;
};
export type ScheduleWeek = {
  days: Array<{ date: string; weekday: number; classes: WeekClass[] }>;
  /** Portal only: the people this account answers for, and their "I'm coming" notices. */
  people: Array<{ personId: string; firstName: string; kind: MemberKind }>;
  intents: Array<{ scheduleId: string; date: string; personId: string }>;
};

export const intentSchema = z.object({
  scheduleId: z.uuid(),
  date: isoDateSchema,
  personId: z.uuid(),
  going: z.boolean(),
});
export type IntentInput = z.infer<typeof intentSchema>;

export type CheckinCodeResponse = { code: string; expiresAt: string };
export const checkinSchema = z.object({
  code: z.string().trim().min(6).max(64),
  personId: z.uuid().optional(),
});
export type CheckinResult = { className: string; firstName: string };
