import type { Belt } from '@bjj/shared';
import { gymDay, monthStart, toDbDate, weekdayOf } from '../common/gym-clock.js';
import type { Tx } from '../db/db.service.js';

/**
 * Fictitious data for the demo gym (docs/plan-demo.md item 7). Every name, phone and e-mail is
 * invented; the e-mails use the reserved .test domain so nothing can ever be sent to them. The
 * repository is public, so real people must never appear here.
 *
 * Runs inside the new gym's DB context (RLS applies as for the API). Deterministic: the same
 * inputs produce the same attendance pattern, so a re-created demo looks the same.
 */

const PLANS = [
  { key: 'adults', name: 'Adultos', fee: 5500, months: 1 },
  { key: 'kids', name: 'Niños', fee: 4000, months: 1 },
  { key: 'twice', name: '2 días/semana', fee: 4000, months: 1 },
  { key: 'quarter', name: 'Adultos trimestral', fee: 15000, months: 3 },
] as const;
type PlanKey = (typeof PLANS)[number]['key'];

/** The gym's real timetable, approved 2026-12-01. ISO weekdays, minutes after midnight. */
const h = (hh: number, mm = 0) => hh * 60 + mm;
const TIMETABLE: Array<{
  name: string;
  audience: 'adults' | 'kids' | 'all';
  days: number[];
  start: number;
  end: number;
}> = [
  { name: 'Kids 5-9', audience: 'kids', days: [1, 5], start: h(17, 30), end: h(18, 30) },
  { name: 'Kids 10-13', audience: 'kids', days: [2, 4], start: h(17, 30), end: h(18, 30) },
  { name: 'Kids competición', audience: 'kids', days: [3], start: h(17, 30), end: h(18, 30) },
  {
    name: 'Adultos (Gi / No-Gi)',
    audience: 'adults',
    days: [1, 2, 3, 4, 5],
    start: h(19, 30),
    end: h(20, 30),
  },
  { name: 'Iniciación', audience: 'adults', days: [1, 3, 5], start: h(8), end: h(9, 30) },
  { name: 'Cardio BJJ', audience: 'adults', days: [2], start: h(8, 30), end: h(9, 30) },
  { name: 'Open Mat', audience: 'all', days: [2, 4], start: h(11), end: h(13) },
];

type Adult = {
  first: string;
  last: string;
  belt: Belt;
  stripes: number;
  plan: PlanKey | null;
  /** Stopped coming this many days ago: shows up in the owner's "not seen" list. */
  away?: number;
  /** Never paid last month: shows up as arrears. */
  owesLastMonth?: boolean;
};
type Kid = Adult & { birth: string; guardian: { first: string; last: string } };

const ADULTS: Adult[] = [
  { first: 'Javier', last: 'Moreno Castillo', belt: 'purple', stripes: 2, plan: 'adults' },
  { first: 'Lucía', last: 'Ferrer Soler', belt: 'blue', stripes: 3, plan: 'adults' },
  { first: 'Daniel', last: 'Ortega Ruiz', belt: 'white', stripes: 2, plan: 'twice' },
  { first: 'Marta', last: 'Navarro Gil', belt: 'white', stripes: 4, plan: 'adults' },
  { first: 'Andrés', last: 'Vidal Pons', belt: 'brown', stripes: 1, plan: 'quarter' },
  { first: 'Sofía', last: 'Romero Mas', belt: 'blue', stripes: 0, plan: 'twice' },
  { first: 'Pablo', last: 'Serrano Llorca', belt: 'white', stripes: 0, plan: 'adults' },
  { first: 'Irene', last: 'Campos Martí', belt: 'purple', stripes: 0, plan: 'quarter' },
  { first: 'Óscar', last: 'Reyes Beltrán', belt: 'black', stripes: 1, plan: null },
  {
    first: 'Rubén',
    last: 'Cortés Alonso',
    belt: 'white',
    stripes: 1,
    plan: 'adults',
    away: 19,
    owesLastMonth: true,
  },
  { first: 'Claudia', last: 'Esteve Ramos', belt: 'blue', stripes: 1, plan: 'twice' },
  { first: 'Álex', last: 'Pérez Quiles', belt: 'white', stripes: 3, plan: 'adults', away: 16 },
];

const KIDS: Kid[] = [
  {
    first: 'Mateo',
    last: 'Ruiz Pastor',
    birth: '2018-03-14',
    belt: 'grey',
    stripes: 2,
    plan: 'kids',
    guardian: { first: 'Elena', last: 'Pastor Ibáñez' },
  },
  {
    first: 'Valeria',
    last: 'Gómez Sanz',
    birth: '2017-09-02',
    belt: 'white',
    stripes: 3,
    plan: 'kids',
    guardian: { first: 'Raúl', last: 'Gómez Prieto' },
  },
  {
    first: 'Hugo',
    last: 'Martín Lozano',
    birth: '2014-06-21',
    belt: 'yellow',
    stripes: 1,
    plan: 'kids',
    guardian: { first: 'Carmen', last: 'Lozano Vera' },
  },
  {
    first: 'Martina',
    last: 'Díaz Cano',
    birth: '2013-11-30',
    belt: 'orange',
    stripes: 0,
    plan: 'kids',
    guardian: { first: 'Sergio', last: 'Díaz Molina' },
  },
  {
    first: 'Leo',
    last: 'Herrera Vidal',
    birth: '2019-01-17',
    belt: 'white',
    stripes: 1,
    plan: 'kids',
    guardian: { first: 'Nuria', last: 'Vidal Roca' },
  },
  {
    first: 'Alba',
    last: 'Santos Rubio',
    birth: '2015-05-08',
    belt: 'grey',
    stripes: 4,
    plan: 'kids',
    guardian: { first: 'Iván', last: 'Santos Mora' },
  },
  {
    first: 'Lucas',
    last: 'Ibáñez Ferri',
    birth: '2016-02-11',
    belt: 'grey',
    stripes: 0,
    plan: 'kids',
    owesLastMonth: true,
    guardian: { first: 'Patricia', last: 'Ferri Gomis' },
  },
  {
    first: 'Noa',
    last: 'Llopis Segura',
    birth: '2014-10-03',
    belt: 'yellow',
    stripes: 2,
    plan: 'kids',
    guardian: { first: 'Jordi', last: 'Llopis Bas' },
  },
];

/** Everyone falls due on a different day: the desk list has some due soon and some later. */
const BILLING_DAYS = [1, 5, 10, 15, 20, 25, 3, 8];

/** Fictitious Spanish mobile numbers: 6XX, deterministic per index. */
const phone = (i: number) => `6${String(10_000_000 + i * 7_919_311).slice(-8)}`;
const email = (first: string, last: string) =>
  `${first}.${last.split(' ')[0]}`
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase() + '@ejemplo.test';

/** Small deterministic hash → [0, 1): attendance looks irregular but is reproducible. */
function chance(...parts: string[]): number {
  let x = 2166136261;
  for (const c of parts.join('|')) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
  return ((x >>> 0) % 1000) / 1000;
}

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** `month` minus `n` months (default 1). */
const previousMonth = (month: string, n = 1) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7);
};

/**
 * `markers` are the staff accounts attendance and payments are attributed to (rotated), so the
 * audit columns look like a real week at the desk rather than one person doing everything.
 */
export async function seedDemo(tx: Tx, gymId: string, markers: string[], timeZone: string) {
  const marker = (i: number) => markers[i % markers.length]!;
  const plans = new Map<PlanKey, { id: string; fee: number; months: number }>();
  for (const p of PLANS) {
    const row = await tx.membershipPlan.create({
      data: { gymId, name: p.name, feeCents: p.fee, periodMonths: p.months },
    });
    plans.set(p.key, { id: row.id, fee: p.fee, months: p.months });
  }

  const schedules: Array<{ id: string; audience: string; weekday: number }> = [];
  for (const c of TIMETABLE) {
    for (const weekday of c.days) {
      const row = await tx.classSchedule.create({
        data: {
          gymId,
          name: c.name,
          audience: c.audience,
          weekday,
          startMinute: c.start,
          endMinute: c.end,
        },
      });
      schedules.push({ id: row.id, audience: c.audience, weekday });
    }
  }

  const today = gymDay(timeZone);
  type Seeded = { id: string; kind: 'adult' | 'kid'; plan: PlanKey | null } & Pick<
    Adult,
    'away' | 'owesLastMonth'
  >;
  const members: Seeded[] = [];
  let n = 0;
  for (const a of ADULTS) {
    const row = await tx.person.create({
      data: {
        gymId,
        isDemo: true,
        billingDay: a.plan ? BILLING_DAYS[n % BILLING_DAYS.length] : null,
        kind: 'adult',
        firstName: a.first,
        lastName: a.last,
        phone: phone(n++),
        email: email(a.first, a.last),
        belt: a.belt,
        stripes: a.stripes,
        planId: a.plan ? plans.get(a.plan)!.id : null,
        joinedOn: toDbDate(addDays(today.date, -30 * (n + 2))),
      },
    });
    members.push({
      id: row.id,
      kind: 'adult',
      plan: a.plan,
      away: a.away,
      owesLastMonth: a.owesLastMonth,
    });
  }
  for (const k of KIDS) {
    const guardian = await tx.person.create({
      data: {
        gymId,
        isDemo: true,
        kind: 'guardian',
        firstName: k.guardian.first,
        lastName: k.guardian.last,
        phone: phone(n++),
        email: email(k.guardian.first, k.guardian.last),
      },
    });
    const row = await tx.person.create({
      data: {
        gymId,
        isDemo: true,
        billingDay: k.plan ? BILLING_DAYS[n % BILLING_DAYS.length] : null,
        kind: 'kid',
        firstName: k.first,
        lastName: k.last,
        birthDate: toDbDate(k.birth),
        belt: k.belt,
        stripes: k.stripes,
        planId: k.plan ? plans.get(k.plan)!.id : null,
        guardianId: guardian.id,
        joinedOn: toDbDate(addDays(today.date, -25 * (n + 1))),
      },
    });
    members.push({
      id: row.id,
      kind: 'kid',
      plan: k.plan,
      away: k.away,
      owesLastMonth: k.owesLastMonth,
    });
  }

  // A month of attendance, up to yesterday: today's lists stay empty so the demo can show
  // marking a class live.
  const attendance = [];
  for (let back = 30; back >= 1; back--) {
    const date = addDays(today.date, -back);
    const weekday = weekdayOf(date);
    for (const s of schedules.filter((x) => x.weekday === weekday)) {
      for (const m of members) {
        if (m.away && back < m.away) continue;
        const fits =
          s.audience === 'all'
            ? true
            : s.audience === 'kids'
              ? m.kind === 'kid'
              : m.kind === 'adult';
        // Open mat is optional extra training: fewer people.
        const rate = s.audience === 'all' ? 0.15 : 0.45;
        if (fits && chance(m.id, s.id, date) < rate) {
          attendance.push({
            gymId,
            scheduleId: s.id,
            personId: m.id,
            classDate: toDbDate(date),
            markedBy: marker(attendance.length),
          });
        }
      }
    }
  }
  await tx.attendance.createMany({ data: attendance });

  // Three months of history. Everyone paid on their billing day, except `owesLastMonth` (stopped
  // paying last month: overdue now) and the `away` ones (did not pay this month). This month, only
  // those whose billing day has already passed have paid, plus a few early payers — so the desk
  // shows paid, due-soon and overdue members side by side.
  const methods = await tx.paymentMethod.findMany({
    where: { gymId },
    orderBy: { createdAt: 'asc' },
  });
  const method = (i: number) => methods[i % 4 === 1 && methods.length > 1 ? 1 : 0]?.id ?? null;
  const payments = [];
  const dayOfMonth = Number(today.date.slice(8));
  const persons = await tx.person.findMany({
    where: { gymId, id: { in: members.map((m) => m.id) } },
    select: { id: true, billingDay: true },
  });
  const billingDay = new Map(persons.map((p) => [p.id, p.billingDay ?? 1]));
  for (const [i, m] of members.entries()) {
    if (!m.plan) continue;
    const plan = plans.get(m.plan)!;
    const day = billingDay.get(m.id)!;
    // Monthly plans: the last three months, one payment each. The quarterly plan: one payment
    // last month covering last month to next month.
    for (const k of plan.months === 1 ? [2, 1, 0] : [1]) {
      const month = previousMonth(today.month, k);
      if (m.owesLastMonth && k <= 1) break;
      if (k === 0 && (m.away || !(day <= dayOfMonth || i % 4 === 0))) break;
      const due = `${month}-${String(day).padStart(2, '0')}`;
      payments.push({
        gymId,
        personId: m.id,
        period: monthStart(month),
        monthsCovered: plan.months,
        amountCents: plan.fee,
        methodId: method(i),
        paidOn: toDbDate(due <= today.date ? due : addDays(today.date, -(i % 3))),
        recordedBy: marker(i),
      });
    }
  }
  await tx.payment.createMany({ data: payments });

  return {
    plans: plans.size,
    classes: schedules.length,
    members: members.length,
    attendance: attendance.length,
    payments: payments.length,
  };
}
