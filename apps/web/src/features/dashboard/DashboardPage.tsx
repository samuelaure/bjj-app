import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { DashboardSummary } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';
import { formatCents, formatDate, formatMonth } from '../../lib/format';

const Card = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4">
    {children}
  </div>
);

/** "2026-11-24" → "24/11": the year is noise on a four-week chart. */
const dayMonth = (iso: string) => formatDate(iso).split('/').slice(0, 2).join('/');

/** The owner's screen: money first (the treasurer's question), then who is drifting away. */
export function DashboardPage() {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<DashboardSummary>('/dashboard'),
  });
  const d = q.data;
  const maxWeek = Math.max(1, ...(d?.attendance.weeks.map((w) => w.count) ?? []));
  const collectedPct = d?.fees.expectedCents
    ? Math.min(100, Math.round((d.fees.collectedCents / d.fees.expectedCents) * 100))
    : 0;

  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">{t('dashboard.title')}</h1>
      <ErrorMessage error={q.error} />
      {d && (
        <>
          <Card>
            <p className="text-sm text-slate-500">
              {t('dashboard.collected', { month: formatMonth(d.fees.month).toLowerCase() })}
            </p>
            <p className="text-3xl font-semibold tabular-nums">
              {formatCents(d.fees.collectedCents)}
            </p>
            <p className="text-sm text-slate-500">
              {t('dashboard.ofExpected', { amount: formatCents(d.fees.expectedCents) })}
            </p>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full bg-emerald-500" style={{ width: `${collectedPct}%` }} />
            </div>
            <p className="font-medium text-amber-700">
              {d.fees.pending > 0
                ? t('dashboard.pending', {
                    count: d.fees.pending,
                    amount: formatCents(d.fees.pendingCents),
                  })
                : t('dashboard.allPaid')}
            </p>
            {d.previousMonth.pending > 0 && (
              <Link
                to={`/payments?month=${d.previousMonth.month}`}
                className="font-medium text-red-700 underline"
              >
                {t('dashboard.arrears', {
                  count: d.previousMonth.pending,
                  month: formatMonth(d.previousMonth.month).split(' ')[0]!.toLowerCase(),
                  amount: formatCents(d.previousMonth.pendingCents),
                })}
              </Link>
            )}
            <Link to="/payments" className="btn-secondary mt-1">
              {t('dashboard.seeWhoOwes')}
            </Link>
          </Card>

          <Card>
            <p className="text-sm text-slate-500">{t('dashboard.members')}</p>
            <p className="text-3xl font-semibold tabular-nums">{d.members.total}</p>
            <p className="text-sm text-slate-500">
              {t('dashboard.membersDetail', { adults: d.members.adults, kids: d.members.kids })}
              {d.members.withoutPlan > 0 && (
                <>
                  {' · '}
                  {t('dashboard.withoutPlan', { count: d.members.withoutPlan })}
                </>
              )}
            </p>
          </Card>

          <Card>
            <p className="text-sm text-slate-500">{t('dashboard.attendance')}</p>
            <p className="text-3xl font-semibold tabular-nums">{d.attendance.last30Days}</p>
            <div className="flex h-28 items-end gap-3 pt-2">
              {d.attendance.weeks.map((w) => (
                <div key={w.start} className="flex flex-1 flex-col items-center gap-1">
                  <span className="text-xs font-medium tabular-nums">{w.count}</span>
                  <div
                    className="w-full rounded-t bg-slate-800"
                    style={{ height: `${Math.max(4, (w.count / maxWeek) * 64)}px` }}
                  />
                  <span className="text-xs text-slate-500">
                    {t('dashboard.weekOf', { date: dayMonth(w.start) })}
                  </span>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <p className="text-sm text-slate-500">{t('dashboard.classes')}</p>
            <ul className="divide-y divide-slate-100">
              {d.attendance.classes.map((c) => (
                <li key={c.name} className="flex items-baseline gap-2 py-2">
                  <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                  <span className="text-sm text-slate-500 tabular-nums">
                    {t('dashboard.perSession', {
                      average: c.average.toLocaleString('es-ES'),
                      sessions: c.sessions,
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <p className="text-sm text-slate-500">{t('dashboard.inactive')}</p>
            {d.inactive.length === 0 ? (
              <p className="text-slate-600">{t('dashboard.inactiveNone')}</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {d.inactive.map((m) => (
                  <li key={m.personId}>
                    <Link to={`/members/${m.personId}`} className="flex flex-col py-2">
                      <span className="font-medium">
                        {m.firstName} {m.lastName}
                      </span>
                      <span className="text-sm text-slate-500">
                        {m.lastSeen
                          ? t('dashboard.lastSeen', { date: formatDate(m.lastSeen) })
                          : t('dashboard.neverSeen')}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </section>
  );
}
