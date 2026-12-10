import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { ClassSession, TodayClasses } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { IconCalendar, IconChevron, IconInbox, IconMat, IconQr } from '../../components/icons';
import { EmptyState, Loading, PageHeader, StatusPill } from '../../components/ui';
import { formatLongDate, formatMinutes } from '../../lib/format';
import { api } from '../../lib/api';
import { useAccess } from '../home/Layout';

/** Minutes after midnight on this device, refreshed every minute (the mat clock). */
function useNowMinute() {
  const read = () => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setNow(read()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/**
 * The teacher's first screen. The class on now (or the next one) is a large card with one
 * action — take the register — because that is what the phone is picked up for on the mat;
 * the rest of the day is a quiet list. Refetched on focus, so counts are fresh.
 */
export function AttendancePage() {
  const { t } = useTranslation();
  const access = useAccess();
  const now = useNowMinute();
  const day = useQuery({
    queryKey: ['classes', 'today'],
    queryFn: () => api<TodayClasses>('/classes'),
  });
  const classes = day.data?.classes ?? [];
  const focus =
    classes.find((c) => c.startMinute <= now && now < c.endMinute) ??
    classes.find((c) => c.startMinute > now) ??
    null;
  const live = focus ? focus.startMinute <= now : false;
  const rest = classes.filter((c) => c !== focus);

  return (
    <section className="flex flex-col gap-5">
      <PageHeader
        eyebrow={day.data ? formatLongDate(day.data.date) : undefined}
        title={t('attendance.title')}
      />
      <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
        <Link to="/schedule" className="chip">
          <IconCalendar className="size-4" />
          {t('attendance.weekLink')}
        </Link>
        {(access.admin || access.instructor) && (
          <Link to="/inbox" className="chip">
            <IconInbox className="size-4" />
            {t('attendance.inboxLink')}
          </Link>
        )}
        {access.desk && (
          <Link to="/checkin/display" className="chip">
            <IconQr className="size-4" />
            {t('attendance.qrLink')}
          </Link>
        )}
      </nav>
      <ErrorMessage error={day.error} onRetry={() => void day.refetch()} />
      {day.isPending && <Loading rows={3} />}
      {day.data && classes.length === 0 && (
        <EmptyState
          icon={<IconMat />}
          title={t('attendance.noClasses')}
          hint={t('ux.noClassesHint')}
          action={
            <Link to="/schedule" className="btn-secondary">
              {t('attendance.weekLink')}
            </Link>
          }
        />
      )}

      {focus && <FocusClass c={focus} live={live} />}

      {rest.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="eyebrow">{focus ? t('ux.restOfDay') : t('ux.dayDone')}</h2>
          <ul className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
            {rest.map((c) => {
              const past = c.endMinute <= now;
              return (
                <li key={c.scheduleId} className="border-b border-line last:border-b-0">
                  <Link
                    to={`/attendance/${c.scheduleId}?date=${c.date}`}
                    className={`flex min-h-18 items-center gap-4 px-4 py-3 hover:bg-sunken active:bg-sunken ${past ? 'text-ink-3' : ''}`}
                  >
                    <span className="w-14 shrink-0">
                      <span
                        className={`display num block text-2xl ${past ? 'text-ink-3' : 'text-ink'}`}
                      >
                        {formatMinutes(c.startMinute)}
                      </span>
                      <span className="num block text-xs text-ink-3">
                        {formatMinutes(c.endMinute)}
                      </span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate font-semibold ${past ? 'text-ink-2' : 'text-ink'}`}
                      >
                        {c.name}
                      </span>
                      <span className="block text-sm text-ink-3">
                        {t(`attendance.audience.${c.audience}`)}
                      </span>
                    </span>
                    <StatusPill tone={c.presentCount > 0 ? 'ok' : 'neutral'}>
                      <span className="num">
                        {t('attendance.present', { count: c.presentCount })}
                      </span>
                    </StatusPill>
                    <IconChevron className="size-5 shrink-0 text-ink-3" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

function FocusClass({ c, live }: { c: ClassSession; live: boolean }) {
  const { t } = useTranslation();
  return (
    <Link
      to={`/attendance/${c.scheduleId}?date=${c.date}`}
      className="group relative flex flex-col gap-4 overflow-hidden rounded-[var(--radius-card)] bg-ink p-5 text-surface shadow-[var(--shadow-pop)]"
    >
      <span aria-hidden className="absolute inset-y-0 right-0 w-2 bg-brand" />
      <span className="flex items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold tracking-wide uppercase ${live ? 'bg-brand text-white' : 'bg-surface/15'}`}
        >
          {live && <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-white" />}
          {live ? t('ux.now') : t('ux.next')}
        </span>
        <span className="num text-sm opacity-80">
          {formatMinutes(c.startMinute)}
          {' – '}
          {formatMinutes(c.endMinute)}
        </span>
      </span>
      <span>
        <span className="display block text-4xl">{c.name}</span>
        <span className="mt-1 block opacity-80">
          {t(`attendance.audience.${c.audience}`)}
          {' · '}
          <span className="num">{t('attendance.present', { count: c.presentCount })}</span>
        </span>
      </span>
      <span className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-surface font-semibold text-ink transition-transform group-active:scale-[0.98]">
        {t('ux.takeRegister')}
        <IconChevron className="size-5" />
      </span>
    </Link>
  );
}
