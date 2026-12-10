import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { DashboardSummary } from '@bjj/shared';
import { BeltBadge, beltColor } from '../../components/BeltBadge';
import { ErrorMessage } from '../../components/ErrorMessage';
import {
  IconAlert,
  IconBelt,
  IconChevron,
  IconDown,
  IconEuro,
  IconMat,
  IconPeople,
  IconUp,
} from '../../components/icons';
import { Avatar, Kpi, Loading, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import {
  daysBetween,
  formatCents,
  formatDate,
  formatLongDate,
  formatMonth,
} from '../../lib/format';

/** "2026-11-24" → "24/11": the year is noise on a four-week chart. */
const dayMonth = (iso: string) => formatDate(iso).split('/').slice(0, 2).join('/');

function Section(props: { title: string; children: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <section id={props.id} className="card gap-4">
      <div className="flex items-center gap-2">
        <h2 className="eyebrow mr-auto">{props.title}</h2>
        {props.action}
      </div>
      {props.children}
    </section>
  );
}

/**
 * The owner's panel. Four figures that each answer a question and lead to the list behind them
 * (who is training, how busy the week is, who owes, who is due a grading), then the detail.
 */
export function DashboardPage() {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<DashboardSummary>('/dashboard'),
  });
  const d = q.data;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow={d ? formatLongDate(d.today) : undefined}
        title={t('dashboard.title')}
        actions={
          <Link to="/finance" className="btn-secondary text-sm">
            {t('dashboard.financeLink')}
          </Link>
        }
      />
      <ErrorMessage error={q.error} onRetry={() => void q.refetch()} />
      {q.isPending && <Loading variant="kpis" />}
      {d && <Panel d={d} />}
    </div>
  );
}

function Panel({ d }: { d: DashboardSummary }) {
  const { t } = useTranslation();
  const [, , prevWeek, thisWeek] = d.attendance.weeks;
  const delta = (thisWeek?.count ?? 0) - (prevWeek?.count ?? 0);
  const owing = d.fees.overdue + d.fees.pending;
  const maxWeek = Math.max(1, ...d.attendance.weeks.map((w) => w.count));
  const maxAvg = Math.max(1, ...d.attendance.classes.map((c) => c.average));
  const totalFees = d.fees.paid + d.fees.pending + d.fees.overdue + d.fees.inactive;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label={t('dashboard.members')}
          value={d.members.total}
          icon={<IconPeople className="size-5" />}
          context={t('dashboard.membersDetail', { adults: d.members.adults, kids: d.members.kids })}
          to="/members"
          linkLabel={t('ux.kpiMembersLink', { count: d.members.total })}
        />
        <Kpi
          label={t('ux.kpiWeek')}
          value={thisWeek?.count ?? 0}
          icon={<IconMat className="size-5" />}
          tone={delta >= 0 ? 'ok' : 'warn'}
          context={
            <span
              className={`inline-flex items-center gap-0.5 ${delta >= 0 ? 'text-ok' : 'text-warn'}`}
            >
              {delta >= 0 ? <IconUp className="size-4" /> : <IconDown className="size-4" />}
              {t('ux.kpiWeekDelta', { count: Math.abs(delta), sign: delta >= 0 ? '+' : '−' })}
            </span>
          }
        />
        <Kpi
          label={t('ux.kpiOwing')}
          value={owing}
          icon={<IconEuro className="size-5" />}
          tone={d.fees.overdue > 0 ? 'danger' : owing > 0 ? 'warn' : 'ok'}
          context={
            owing === 0 ? (
              t('dashboard.allPaid')
            ) : (
              <span className="flex flex-col">
                {d.fees.overdue > 0 && (
                  <span className="font-semibold text-danger">
                    {t('ux.kpiOverdueAmount', { amount: formatCents(d.fees.overdueCents) })}
                  </span>
                )}
                {d.fees.pending > 0 && (
                  <span>
                    {t('ux.kpiPendingAmount', { amount: formatCents(d.fees.pendingCents) })}
                  </span>
                )}
              </span>
            )
          }
          to={d.fees.overdue > 0 ? '/payments?filter=overdue' : '/payments?filter=pending'}
          linkLabel={t('dashboard.seeWhoOwes')}
        />
        <Kpi
          label={t('ux.kpiGrading')}
          value={d.topAttendance.length}
          icon={<IconBelt className="size-5" />}
          tone="brand"
          context={t('ux.kpiGradingContext')}
          to="#promociones"
          linkLabel={t('ux.gradingTitle')}
        />
      </div>

      {d.reportsPending > 0 && (
        <Link
          to="/payments"
          className="flex items-center gap-3 rounded-[var(--radius-card)] border border-warn/30 bg-warn-soft p-3 font-semibold text-warn"
        >
          <IconAlert className="size-5 shrink-0" />
          <span className="flex-1">{t('dashboard.reports', { count: d.reportsPending })}</span>
          <IconChevron className="size-5" />
        </Link>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <Section
            title={t('dashboard.collected', { month: formatMonth(d.fees.month).toLowerCase() })}
            action={
              <Link
                to="/payments"
                className="text-sm font-semibold whitespace-nowrap text-ink-2 underline-offset-2 hover:text-ink hover:underline"
              >
                {t('dashboard.seeWhoOwes')}
              </Link>
            }
          >
            <p className="display num text-5xl">{formatCents(d.fees.collectedCents)}</p>
            {totalFees > 0 && (
              <div className="flex flex-col gap-2">
                <div className="flex h-2.5 overflow-hidden rounded-full bg-sunken" aria-hidden>
                  <span className="bg-ok" style={{ flex: d.fees.paid }} />
                  <span className="bg-warn" style={{ flex: d.fees.pending }} />
                  <span className="bg-danger" style={{ flex: d.fees.overdue }} />
                  <span className="bg-ink-3" style={{ flex: d.fees.inactive }} />
                </div>
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
                  <Legend tone="bg-ok" label={t('payStatus.paid')} count={d.fees.paid} />
                  <Legend tone="bg-warn" label={t('ux.dueThisWeek')} count={d.fees.pending} />
                  <Legend tone="bg-danger" label={t('payStatus.overdue')} count={d.fees.overdue} />
                  {d.fees.inactive > 0 && (
                    <Legend
                      tone="bg-ink-3"
                      label={t('payStatus.inactive')}
                      count={d.fees.inactive}
                    />
                  )}
                </ul>
              </div>
            )}
          </Section>
        </div>

        <div className="lg:col-span-3">
          <Section title={t('dashboard.attendance')}>
            <div className="flex items-baseline gap-2">
              <p className="display num text-5xl">{d.attendance.last30Days}</p>
              <p className="text-sm text-ink-3">{t('ux.checkins')}</p>
            </div>
            <div className="flex h-36 items-end gap-3">
              {d.attendance.weeks.map((w, i) => {
                const current = i === d.attendance.weeks.length - 1;
                return (
                  <div
                    key={w.start}
                    className="flex h-full flex-1 flex-col items-center justify-end gap-1.5"
                  >
                    <span
                      className={`num text-sm font-semibold ${current ? 'text-ink' : 'text-ink-3'}`}
                    >
                      {w.count}
                    </span>
                    <div
                      className={`w-full rounded-md ${current ? 'bg-ink' : 'bg-line'}`}
                      style={{ height: `${Math.max(6, (w.count / maxWeek) * 84)}px` }}
                    />
                    <span
                      className={`text-xs ${current ? 'font-semibold text-ink' : 'text-ink-3'}`}
                    >
                      {current
                        ? t('ux.thisWeek')
                        : t('dashboard.weekOf', { date: dayMonth(w.start) })}
                    </span>
                  </div>
                );
              })}
            </div>
          </Section>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section id="promociones" title={t('ux.gradingTitle')}>
          <p className="-mt-2 text-sm text-ink-3">{t('ux.gradingHint')}</p>
          {d.topAttendance.length === 0 ? (
            <p className="text-ink-2">{t('ux.gradingNone')}</p>
          ) : (
            <ol className="-mx-2 flex flex-col">
              {d.topAttendance.map((p) => (
                <li key={p.personId}>
                  <Link
                    to={`/members/${p.personId}`}
                    className="flex min-h-14 items-center gap-3 rounded-lg px-2 hover:bg-sunken"
                  >
                    <Avatar
                      first={p.firstName}
                      last={p.lastName}
                      ring={beltColor(p.belt)}
                      size="sm"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">
                        {p.firstName} {p.lastName}
                      </span>
                      <BeltBadge belt={p.belt} stripes={p.stripes} size="sm" />
                    </span>
                    <span className="text-right">
                      <span className="display num block text-2xl">{p.classes}</span>
                      <span className="block text-xs text-ink-3">{t('ux.classes30')}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </Section>

        <Section title={t('dashboard.inactive')}>
          {d.inactive.length === 0 ? (
            <p className="text-ink-2">{t('dashboard.inactiveNone')}</p>
          ) : (
            <ul className="-mx-2 flex flex-col">
              {d.inactive.map((m) => {
                const days = m.lastSeen ? daysBetween(m.lastSeen, d.today) : null;
                return (
                  <li key={m.personId}>
                    <Link
                      to={`/members/${m.personId}`}
                      className="flex min-h-14 items-center gap-3 rounded-lg px-2 hover:bg-sunken"
                    >
                      <Avatar first={m.firstName} last={m.lastName} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">
                          {m.firstName} {m.lastName}
                        </span>
                        <span className="block text-sm text-ink-3">
                          {m.lastSeen
                            ? t('dashboard.lastSeen', { date: formatDate(m.lastSeen) })
                            : t('dashboard.neverSeen')}
                        </span>
                      </span>
                      {days !== null && (
                        <span className="text-right">
                          <span className="display num block text-2xl text-warn">{days}</span>
                          <span className="block text-xs text-ink-3">{t('ux.daysAway')}</span>
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      </div>

      <Section title={t('dashboard.classes')}>
        <ul className="flex flex-col gap-3">
          {d.attendance.classes.map((c) => (
            <li
              key={c.name}
              className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 md:grid-cols-[14rem_1fr_auto]"
            >
              <span className="truncate font-medium">{c.name}</span>
              <span
                className="col-span-2 row-start-2 h-2 overflow-hidden rounded-full bg-sunken md:col-span-1 md:row-start-1 md:col-start-2"
                aria-hidden
              >
                <span
                  className="block h-full rounded-full bg-ink-2"
                  style={{ width: `${(c.average / maxAvg) * 100}%` }}
                />
              </span>
              <span className="num text-right text-sm text-ink-3 md:col-start-3">
                {t('dashboard.perSession', {
                  average: c.average.toLocaleString('es-ES'),
                  sessions: c.sessions,
                })}
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

function Legend(props: { tone: string; label: string; count: number }) {
  return (
    <li className="inline-flex items-center gap-1.5">
      <span aria-hidden className={`size-2 rounded-full ${props.tone}`} />
      {props.label}
      <span className="num font-semibold text-ink">{props.count}</span>
    </li>
  );
}
