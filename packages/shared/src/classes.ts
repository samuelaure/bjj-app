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
