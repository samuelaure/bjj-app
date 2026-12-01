/**
 * "Today" and "this month" in the gym's own time zone. The server runs in UTC: between 00:00 and
 * 01:00/02:00 Madrid time the UTC date is still yesterday, so attendance would land on the wrong
 * day and, on the 1st, payments on the wrong month.
 */
export type GymDay = {
  /** YYYY-MM-DD */
  date: string;
  /** YYYY-MM */
  month: string;
  /** ISO weekday, 1 = Monday … 7 = Sunday. */
  weekday: number;
};

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export function gymDay(timeZone: string, now: Date = new Date()): GymDay {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value;
  const month = `${get('year')}-${get('month')}`;
  return { date: `${month}-${get('day')}`, month, weekday: WEEKDAYS[get('weekday')]! };
}

/** ISO weekday of a calendar date (no time zone involved: the date is already local). */
export function weekdayOf(date: string): number {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Prisma @db.Date columns take and return midnight-UTC Dates. */
export const toDbDate = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);
export const monthStart = (month: string) => toDbDate(`${month}-01`);

/** Minutes after midnight now, in the gym's time zone (class times are stored the same way). */
export function gymMinuteOfDay(timeZone: string, now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)!.value);
  return get('hour') * 60 + get('minute');
}
