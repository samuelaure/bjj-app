import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { IntentInput, ScheduleWeek, WeekClass } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';
import { formatMinutes } from '../../lib/format';

const KEY = ['schedule'] as const;
const dayName = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const label = (iso: string) => {
  const s = dayName.format(new Date(`${iso}T00:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const fits = (c: WeekClass, kind: 'adult' | 'kid') =>
  c.audience === 'all' || (c.audience === 'kids') === (kind === 'kid');

/**
 * The next 7 days, one block per day — a phone is too narrow for a 7-column grid, and "today
 * first" is what people look for. Members and guardians get an "I'm coming" toggle per person.
 */
export function SchedulePage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const week = useQuery({ queryKey: KEY, queryFn: () => api<ScheduleWeek>('/schedule') });
  const intent = useMutation({
    mutationFn: (body: IntentInput) => api<void>('/schedule/intent', { method: 'PUT', body }),
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  });
  const w = week.data;
  const going = (scheduleId: string, date: string, personId: string) =>
    w?.intents.some(
      (i) => i.scheduleId === scheduleId && i.date === date && i.personId === personId,
    ) ?? false;

  return (
    <section className="flex flex-col gap-4 pb-8">
      <h1 className="text-2xl font-semibold">{t('schedule.title')}</h1>
      {w && w.people.length > 0 && <p className="text-sm text-slate-500">{t('schedule.help')}</p>}
      <ErrorMessage error={week.error ?? intent.error} />
      {w?.days.map((d, i) => (
        <div key={d.date} className="flex flex-col gap-2">
          <h2 className="font-semibold">
            {i === 0 ? `${t('schedule.today')} · ${label(d.date)}` : label(d.date)}
          </h2>
          {d.classes.length === 0 && (
            <p className="text-sm text-slate-500">{t('schedule.noClasses')}</p>
          )}
          <ul className="flex flex-col gap-2">
            {d.classes.map((c) => {
              const who = w.people.filter((p) => fits(c, p.kind));
              return (
                <li
                  key={c.scheduleId}
                  className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3"
                >
                  <div className="flex items-baseline gap-3">
                    <span className="w-24 shrink-0 text-sm font-medium tabular-nums">
                      {formatMinutes(c.startMinute)}
                      {' – '}
                      {formatMinutes(c.endMinute)}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                  </div>
                  {(c.instructorName || c.capacity) && (
                    <p className="text-xs text-slate-500">
                      {[
                        c.instructorName,
                        c.capacity && t('schedule.capacity', { count: c.capacity }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {who.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {who.map((p) => {
                        const on = going(c.scheduleId, d.date, p.personId);
                        return (
                          <button
                            key={p.personId}
                            type="button"
                            aria-pressed={on}
                            disabled={intent.isPending}
                            onClick={() =>
                              intent.mutate({
                                scheduleId: c.scheduleId,
                                date: d.date,
                                personId: p.personId,
                                going: !on,
                              })
                            }
                            className={`min-h-10 rounded-full px-3 text-sm font-medium ${on ? 'bg-sky-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300'}`}
                          >
                            {w.people.length > 1
                              ? t('schedule.goingFor', { name: p.firstName })
                              : on
                                ? t('schedule.going')
                                : t('schedule.notGoing')}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
