import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { FinanceSummary } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Loading, PageHeader } from '../../components/ui';
import { api } from '../../lib/api';
import { formatCents, formatMonth } from '../../lib/format';

const pct = (x: number) => `${Math.round(x * 100)} %`;

/** One figure: label, big number, and the one line that says how it is computed. */
function Stat(props: {
  label: string;
  value: ReactNode;
  how: string;
  tone?: string;
  children?: ReactNode;
}) {
  return (
    <div className="card gap-1">
      <p className="text-sm text-slate-500">{props.label}</p>
      <p className={`text-2xl font-semibold tabular-nums ${props.tone ?? ''}`}>{props.value}</p>
      {props.children}
      <p className="text-xs text-slate-500">{props.how}</p>
    </div>
  );
}

/**
 * Admin finance panel. Every number states its method in one line; with under three months of
 * history the rates are flagged as estimates. Shop and event income will join when they exist.
 */
export function FinancePage() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ['finance'], queryFn: () => api<FinanceSummary>('/finance') });
  if (q.isPending) return <Loading rows={6} />;
  if (!q.data) return <ErrorMessage error={q.error} />;
  const f = q.data;
  const ratio = f.expectedMonthlyCents
    ? Math.min(1, f.collectedMembershipCents / f.expectedMonthlyCents)
    : 0;
  const maxProj = Math.max(1, ...f.projection.map((p) => p.totalCents));
  return (
    <section className="flex flex-col gap-4 pb-8">
      <PageHeader title={t('finance.title')} subtitle={formatMonth(f.month)} />
      {f.estimate && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {t('finance.estimateNote', { months: f.monthsOfData })}
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        <Stat
          label={t('finance.expected')}
          value={formatCents(f.expectedMonthlyCents)}
          how={t('finance.expectedHow')}
        />
        <Stat
          label={t('finance.collected')}
          value={formatCents(f.collectedCents)}
          how={t('finance.collectedHow', { membership: formatCents(f.collectedMembershipCents) })}
        >
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full bg-emerald-500" style={{ width: `${ratio * 100}%` }} />
          </div>
          <p className="text-xs text-slate-600">{t('finance.ofExpected', { pct: pct(ratio) })}</p>
        </Stat>
        <Stat
          label={t('finance.adjusted')}
          value={formatCents(f.adjustedExpectedCents)}
          how={t('finance.adjustedHow', { rate: pct(f.unpaidRate) })}
        />
        <Stat
          label={t('finance.pending')}
          value={formatCents(f.pending.cents)}
          tone="text-amber-700"
          how={t('finance.people', { count: f.pending.count })}
        />
        <Stat
          label={t('finance.overdue')}
          value={formatCents(f.overdue.cents)}
          tone="text-red-700"
          how={t('finance.people', { count: f.overdue.count })}
        />
        <Stat
          label={t('finance.lateRate')}
          value={pct(f.lateRate)}
          how={t('finance.lateRateHow', { months: f.monthsOfData, unpaid: pct(f.unpaidRate) })}
        />
        <Stat
          label={t('finance.avgPerMember')}
          value={formatCents(f.avgPerMemberCents)}
          how={t('finance.avgHow', { count: f.activeMembers })}
        />
        <Stat
          label={t('finance.movements')}
          value={`+${f.joinsThisMonth} / −${f.leavesThisMonth}`}
          how={t('finance.churnHow', { rate: pct(f.churnRate) })}
        />
      </div>

      <div className="card">
        <h2 className="font-medium">{t('finance.projection')}</h2>
        <div className="flex h-40 items-end gap-4">
          {f.projection.map((p) => (
            <div key={p.month} className="flex flex-1 flex-col items-center gap-1">
              <span className="text-xs font-medium tabular-nums">{formatCents(p.totalCents)}</span>
              <div
                className="flex w-full flex-col-reverse overflow-hidden rounded-t"
                style={{ height: `${(p.totalCents / maxProj) * 100}px` }}
              >
                <div
                  className="bg-slate-800"
                  style={{ height: `${(p.membershipCents / Math.max(1, p.totalCents)) * 100}%` }}
                />
                <div
                  className="bg-sky-500"
                  style={{ height: `${(p.insuranceCents / Math.max(1, p.totalCents)) * 100}%` }}
                />
                <div
                  className="bg-amber-400"
                  style={{ height: `${(p.registrationCents / Math.max(1, p.totalCents)) * 100}%` }}
                />
              </div>
              <span className="text-xs text-slate-500">{formatMonth(p.month).split(' ')[0]}</span>
            </div>
          ))}
        </div>
        <p className="flex flex-wrap gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-sm bg-slate-800" />
            {t('finance.legendMembership')}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-sm bg-sky-500" />
            {t('finance.legendInsurance')}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-sm bg-amber-400" />
            {t('finance.legendRegistration')}
          </span>
        </p>
        <p className="text-xs text-slate-500">{t('finance.projectionHow')}</p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Breakdown
          title={t('finance.byPlan')}
          rows={f.byPlan.map((p) => [
            p.name,
            t('finance.people', { count: p.members }),
            formatCents(p.monthlyCents),
          ])}
          empty={t('finance.none')}
        />
        <Breakdown
          title={t('finance.byMethod')}
          rows={f.byMethod.map((m) => [
            m.name,
            t('finance.payments', { count: m.count }),
            formatCents(m.cents),
          ])}
          empty={t('finance.none')}
        />
      </div>
    </section>
  );
}

function Breakdown(props: { title: string; rows: string[][]; empty: string }) {
  return (
    <div className="card">
      <h2 className="font-medium">{props.title}</h2>
      {props.rows.length === 0 ? (
        <p className="text-sm text-slate-500">{props.empty}</p>
      ) : (
        <table className="w-full text-sm">
          <tbody className="divide-y divide-slate-100">
            {props.rows.map((r) => (
              <tr key={r[0]}>
                <td className="py-2 font-medium">{r[0]}</td>
                <td className="py-2 text-slate-500">{r[1]}</td>
                <td className="py-2 text-right tabular-nums">{r[2]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
