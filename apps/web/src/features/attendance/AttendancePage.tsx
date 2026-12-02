import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { TodayClasses } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';
import { formatDate, formatMinutes } from '../../lib/format';
import { useAccess } from '../home/Layout';

/** The day's timetable. Refetched on focus, so counts are fresh when the phone is picked up. */
export function AttendancePage() {
  const { t } = useTranslation();
  const access = useAccess();
  const day = useQuery({
    queryKey: ['classes', 'today'],
    queryFn: () => api<TodayClasses>('/classes'),
  });

  return (
    <section className="flex flex-col gap-4">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="mr-auto text-2xl font-semibold">{t('attendance.title')}</h1>
          {(access.admin || access.instructor) && (
            <Link to="/inbox" className="text-sm text-slate-600 underline">
              {t('attendance.inboxLink')}
            </Link>
          )}
          <Link to="/schedule" className="text-sm text-slate-600 underline">
            {t('attendance.weekLink')}
          </Link>
          {access.desk && (
            <Link to="/checkin/display" className="btn-secondary text-sm">
              {t('attendance.qrLink')}
            </Link>
          )}
        </div>
        {day.data && (
          <p className="text-slate-500">
            {t('attendance.today')}
            {' · '}
            {formatDate(day.data.date)}
          </p>
        )}
      </div>
      <ErrorMessage error={day.error} />
      {day.data?.classes.length === 0 && (
        <p className="py-8 text-center text-slate-500">{t('attendance.noClasses')}</p>
      )}
      <ul className="flex flex-col gap-3">
        {day.data?.classes.map((c) => (
          <li key={c.scheduleId}>
            <Link
              to={`/attendance/${c.scheduleId}?date=${c.date}`}
              className="flex min-h-20 items-center gap-4 rounded-xl border border-slate-200 bg-white p-4 active:bg-slate-100"
            >
              <span className="w-14 shrink-0 text-center">
                <span className="block text-lg font-semibold tabular-nums">
                  {formatMinutes(c.startMinute)}
                </span>
                <span className="block text-xs text-slate-500 tabular-nums">
                  {formatMinutes(c.endMinute)}
                </span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{c.name}</span>
                <span className="block text-sm text-slate-500">
                  {t(`attendance.audience.${c.audience}`)}
                </span>
              </span>
              <span
                className={`rounded-full px-3 py-1 text-sm font-medium tabular-nums ${c.presentCount > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}
              >
                {t('attendance.present', { count: c.presentCount })}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
