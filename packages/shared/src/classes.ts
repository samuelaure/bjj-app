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
  source: 'desk' | 'qr' | 'scan' | null;
  /** Said "I'm coming" beforehand (a heads-up, not attendance). */
  intends: boolean;
};

export type ClassRoster = {
  session: ClassSession;
  entries: RosterEntry[];
};

/** The instructor read a member's personal QR (app or printed card). */
export const scanAttendanceSchema = z.object({
  date: isoDateSchema,
  token: z.string().trim().min(16).max(64),
});
export type ScanAttendance = z.infer<typeof scanAttendanceSchema>;
export type ScanResult = { firstName: string; lastName: string; already: boolean };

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
  instructorName: string | null;
  capacity: number | null;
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

/** A class in the editable weekly timetable (admin). Removing one retires it (active = false). */
export type TimetableClass = {
  id: string;
  name: string;
  audience: ClassAudience;
  /** ISO weekday, 1 = Monday. */
  weekday: number;
  startMinute: number;
  endMinute: number;
  instructorId: string | null;
  instructorName: string | null;
  capacity: number | null;
  active: boolean;
};

export const timetableInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    audience: z.enum(CLASS_AUDIENCES),
    weekday: z.number().int().min(1).max(7),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
    instructorId: z.uuid().nullable(),
    capacity: z.number().int().min(1).max(500).nullable(),
  })
  .refine((c) => c.endMinute > c.startMinute, { path: ['endMinute'], message: 'end_before_start' });
export type TimetableInput = z.infer<typeof timetableInputSchema>;
