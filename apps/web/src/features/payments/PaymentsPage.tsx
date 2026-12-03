import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  PAYMENT_CONCEPTS,
  type DeskEntry,
  type PlanChangeRow,
  type DeskStatus,
  type PaymentConcept,
  type PaymentMethod,
  type PaymentRow,
  type RecordPayment,
  type ReportRow,
} from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { EmptyState, Loading, Modal } from '../../components/ui';
import { Link } from 'react-router';
import { api } from '../../lib/api';
import { formatCents, formatDate, formatMonth, matches, sortPeople } from '../../lib/format';
import { SORT_LABEL, useSort } from '../../components/SortSelect';
import { SORT_KEYS } from '../../lib/format';
import { MEMBERS_KEY, STATUS_DOT } from '../members/MembersPage';

type Filter = 'overdue' | 'pending' | 'paid' | 'inactive' | 'all';

export const useMethods = () =>
  useQuery({
    queryKey: ['payment-methods'],
    queryFn: () => api<PaymentMethod[]>('/payment-methods'),
  });

/** Invalidates everything a payment changes: desk, members, member pages, summary. */
export function useRefreshPayments() {
  const qc = useQueryClient();
  return async () => {
    await qc.invalidateQueries({ queryKey: ['payments'] });
    await qc.invalidateQueries({ queryKey: MEMBERS_KEY });
    await qc.invalidateQueries({ queryKey: ['dashboard'] });
    await qc.invalidateQueries({ queryKey: ['payment-reports'] });
  };
}

/**
 * The desk: receipts members sent first (they are waiting for an answer), then everyone ordered
 * overdue → due this week → paid. One tap opens the charge form with the plan's price and the
 * first method preselected.
 */
export function PaymentsPage() {
  const { t } = useTranslation();
  const desk = useQuery({
    queryKey: ['payments', 'desk'],
    queryFn: () => api<DeskStatus>('/payments'),
  });
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  // Default keeps the desk's order (overdue first); name/belt sorts are on request.
  const [sort, setSort] = useSort('payments', 'name-asc');
  const [byStatus, setByStatus] = useState(true);
  const [open, setOpen] = useState<DeskEntry | null>(null);
  const refresh = useRefreshPayments();
  const done = async () => {
    setOpen(null);
    await refresh();
  };

  const entries = desk.data?.entries ?? [];
  const count = (s: Filter) => entries.filter((e) => e.status === s).length;
  const filtered = entries.filter(
    (e) => (filter === 'all' || e.status === filter) && matches(query, e.firstName, e.lastName),
  );
  const visible = byStatus ? filtered : sortPeople(filtered, sort);
  const filters: Array<[Filter, string]> = [
    ['all', t('payments.filterAll')],
    ['overdue', t('payments.filterOverdue')],
    ['pending', t('payments.filterPending')],
    ['paid', t('payments.filterPaid')],
    ['inactive', t('payments.filterInactive')],
  ];

  return (
    <section className="flex flex-col gap-3">
      <ReportsToReview />
      <PlanChangesToReview />
      <div className="sticky top-0 z-10 -mx-4 flex flex-col gap-2 bg-slate-50/95 px-4 pt-1 pb-2 backdrop-blur">
        <h1 className="text-2xl font-semibold">{t('payments.title')}</h1>
        {desk.data && (
          <p className="text-sm text-slate-500">
            {t('payments.summary', {
              overdue: count('overdue'),
              pending: count('pending'),
              paid: count('paid'),
              inactive: count('inactive'),
            })}
          </p>
        )}
        <input
          type="search"
          className="field"
          placeholder={t('payments.searchPlaceholder')}
          aria-label={t('actions.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="flex items-center gap-2">
          <select
            aria-label={t('sort.label')}
            className="field min-h-9 w-auto py-1 text-sm"
            value={byStatus ? 'status' : sort}
            onChange={(e) => {
              if (e.target.value === 'status') setByStatus(true);
              else {
                setByStatus(false);
                setSort(e.target.value as typeof sort);
              }
            }}
          >
            <option value="status">{t('sort.status')}</option>
            {SORT_KEYS.map((k) => (
              <option key={k} value={k}>
                {t(`sort.${SORT_LABEL[k]}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-2 overflow-x-auto">
          {filters.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={`min-h-9 shrink-0 rounded-full px-3 text-sm font-medium ${filter === value ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <ErrorMessage error={desk.error} />
      {desk.isPending && <Loading />}
      {desk.data && visible.length === 0 && <EmptyState title={t('payments.noneInFilter')} />}

      {visible.length > 0 && (
        <>
          {/* Phone */}
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white md:hidden">
            {visible.map((e) => (
              <li key={e.personId} className="flex flex-col gap-2 px-3 py-3">
                <div className="flex items-center gap-3">
                  <span
                    className={`size-2.5 shrink-0 rounded-full ${STATUS_DOT[e.status]}`}
                    role="img"
                    aria-label={t(`payStatus.${e.status}`)}
                  />
                  <Link to={`/members/${e.personId}`} className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {e.firstName} {e.lastName}
                    </span>
                    <DueLine entry={e} />
                  </Link>
                  <ChargeButton entry={e} onClick={() => setOpen(e)} />
                </div>
                {e.lastPayment && <LastPayment entry={e} className="pl-5" />}
              </li>
            ))}
          </ul>
          {/* Desktop */}
          <div className="hidden max-h-[calc(100dvh-16rem)] overflow-auto rounded-xl border border-slate-200 bg-white md:block">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 z-10 bg-slate-100 text-xs tracking-wide text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3 font-medium">{t('members.colName')}</th>
                  <th className="px-4 py-3 font-medium">{t('members.colStatus')}</th>
                  <th className="px-4 py-3 font-medium">{t('portal.nextDue')}</th>
                  <th className="px-4 py-3 font-medium">{t('members.plan')}</th>
                  <th className="px-4 py-3 font-medium">{t('payments.lastPaymentCol')}</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((e) => (
                  <tr key={e.personId} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <Link to={`/members/${e.personId}`} className="font-medium hover:underline">
                        {e.firstName} {e.lastName}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className={`size-2.5 rounded-full ${STATUS_DOT[e.status]}`}
                          aria-hidden
                        />
                        {t(`payStatus.${e.status}`)}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <DueLine entry={e} />
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {e.planName ?? t('members.noPlan')}
                    </td>
                    <td className="px-4 py-2.5">
                      {e.lastPayment ? <LastPayment entry={e} /> : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <ChargeButton entry={e} onClick={() => setOpen(e)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Modal
        open={open !== null}
        title={open ? `${t('payments.chargeTitle')} · ${open.firstName} ${open.lastName}` : ''}
        onClose={() => setOpen(null)}
      >
        {open && <ChargeForm entry={open} onDone={done} />}
      </Modal>
    </section>
  );
}

export function ChargeForm(props: { entry: DeskEntry; onDone: () => Promise<void> }) {
  const { t } = useTranslation();
  const methods = useMethods();
  const [euros, setEuros] = useState(((props.entry.feeCents ?? 0) / 100).toString());
  const [methodId, setMethodId] = useState('');
  // No plan: only one-off concepts make sense (there is no period to cover).
  const [concept, setConcept] = useState<PaymentConcept>(
    props.entry.feeCents === null ? 'other' : 'membership',
  );
  const [periods, setPeriods] = useState(1);
  const pickPeriods = (n: number) => {
    setPeriods(n);
    setEuros((((props.entry.feeCents ?? 0) * n) / 100).toString());
  };
  const chosen = methodId || methods.data?.[0]?.id || '';
  const charge = useMutation({
    mutationFn: (body: RecordPayment) => api<PaymentRow>('/payments', { method: 'POST', body }),
    onSuccess: props.onDone,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Typed with a comma on Spanish keyboards ("55,50"); cents as an integer, never a float sum.
    const cents = Math.round(Number(euros.replace(',', '.')) * 100);
    charge.mutate({
      personId: props.entry.personId,
      methodId: chosen,
      amountCents: cents,
      concept,
      periods: concept === 'membership' ? periods : 1,
    });
  };
  const months = (props.entry.periodMonths ?? 1) * periods;
  const from = props.entry.nextDue ? formatMonth(props.entry.nextDue.slice(0, 7)) : '';
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor={`con-${props.entry.personId}`}>
            {t('payments.concept')}
          </label>
          <select
            id={`con-${props.entry.personId}`}
            className="field"
            value={concept}
            onChange={(e) => setConcept(e.target.value as PaymentConcept)}
          >
            {PAYMENT_CONCEPTS.filter(
              (c) => c !== 'membership' || props.entry.feeCents !== null,
            ).map((c) => (
              <option key={c} value={c}>
                {t(`paymentConcept.${c}`)}
              </option>
            ))}
          </select>
        </div>
        {concept === 'membership' && (
          <div>
            <label className="label" htmlFor={`per-${props.entry.personId}`}>
              {t('payments.periods')}
            </label>
            <select
              id={`per-${props.entry.personId}`}
              className="field"
              value={periods}
              onChange={(e) => pickPeriods(Number(e.target.value))}
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <p className="text-sm text-slate-500">
        {concept === 'membership'
          ? t('payments.covers', { count: months, from })
          : t('payments.oneOff')}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor={`amt-${props.entry.personId}`}>
            {t('payments.amount')}
          </label>
          <input
            id={`amt-${props.entry.personId}`}
            className="field"
            inputMode="decimal"
            required
            pattern="[0-9]+([.,][0-9]{1,2})?"
            value={euros}
            onChange={(e) => setEuros(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor={`met-${props.entry.personId}`}>
            {t('payments.method')}
          </label>
          <select
            id={`met-${props.entry.personId}`}
            className="field"
            value={chosen}
            onChange={(e) => setMethodId(e.target.value)}
          >
            {methods.data?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <button className="btn-primary" disabled={charge.isPending || !chosen}>
        {t('actions.confirm')}
      </button>
      <ErrorMessage error={charge.error ?? methods.error} />
    </form>
  );
}

export function VoidForm(props: {
  payment: PaymentRow;
  onDone: () => Promise<void>;
  /** Payments and "not charged"/pause rows are voided through different routes. */
  path?: string;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const voidIt = useMutation({
    mutationFn: () =>
      api<void>(props.path ?? `/payments/${props.payment.id}/void`, {
        method: 'POST',
        body: { reason },
      }),
    onSuccess: props.onDone,
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        voidIt.mutate();
      }}
      className="flex flex-col gap-2 rounded-lg bg-slate-50 p-3"
    >
      <label className="label" htmlFor={`void-${props.payment.id}`}>
        {t('payments.voidReason')}
      </label>
      <input
        id={`void-${props.payment.id}`}
        className="field"
        required
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <button className="btn-secondary" disabled={voidIt.isPending}>
        {t('payments.voidConfirm')}
      </button>
      <ErrorMessage error={voidIt.error} />
    </form>
  );
}

/** Payment reports from the portal, oldest decision first. Hidden when there are none. */
function ReportsToReview() {
  const { t } = useTranslation();
  const reports = useQuery({
    queryKey: ['payment-reports'],
    queryFn: () => api<ReportRow[]>('/payment-reports'),
  });
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const refresh = useRefreshPayments();
  const decide = useMutation({
    mutationFn: (v: { id: string; approve: boolean }) =>
      v.approve
        ? api<void>(`/payment-reports/${v.id}/approve`, { method: 'POST' })
        : api<void>(`/payment-reports/${v.id}/reject`, { method: 'POST', body: { reason } }),
    onSuccess: async () => {
      setRejecting(null);
      setReason('');
      await refresh();
    },
  });
  if (!reports.data?.length) return <ErrorMessage error={reports.error} />;
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3">
      <h2 className="font-semibold">{t('payments.reports')}</h2>
      <ul className="flex flex-col gap-3">
        {reports.data.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 rounded-lg bg-white p-3">
            <p className="font-medium">
              {t('payments.reportFrom', {
                name: r.personName,
                amount: formatCents(r.amountCents),
                method: r.methodName,
              })}
            </p>
            {r.note && <p className="text-sm text-slate-600">{r.note}</p>}
            <a
              href={`/api/payment-reports/${r.id}/file`}
              target="_blank"
              rel="noreferrer"
              className="text-sm font-medium underline"
            >
              {t('payments.viewReceipt')}
            </a>
            {rejecting === r.id ? (
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  decide.mutate({ id: r.id, approve: false });
                }}
              >
                <label className="label" htmlFor={`rej-${r.id}`}>
                  {t('payments.rejectReason')}
                </label>
                <input
                  id={`rej-${r.id}`}
                  className="field"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <button className="btn-secondary" disabled={decide.isPending}>
                  {t('payments.reject')}
                </button>
              </form>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ id: r.id, approve: true })}
                >
                  {t('payments.approve')}
                </button>
                <button type="button" className="btn-secondary" onClick={() => setRejecting(r.id)}>
                  {t('payments.reject')}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <ErrorMessage error={decide.error} />
    </div>
  );
}

/** Plan-change requests from the portal; hidden when there are none. */
function PlanChangesToReview() {
  const { t } = useTranslation();
  const refresh = useRefreshPayments();
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ['plan-changes'],
    queryFn: () => api<PlanChangeRow[]>('/plan-changes'),
  });
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const decide = useMutation({
    mutationFn: (v: { id: string; approve: boolean }) =>
      v.approve
        ? api<void>(`/plan-changes/${v.id}/approve`, { method: 'POST' })
        : api<void>(`/plan-changes/${v.id}/reject`, { method: 'POST', body: { note } }),
    onSuccess: async () => {
      setRejecting(null);
      setNote('');
      await qc.invalidateQueries({ queryKey: ['plan-changes'] });
      await refresh();
    },
  });
  if (!list.data?.length) return <ErrorMessage error={list.error} />;
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-sky-300 bg-sky-50 p-3">
      <h2 className="font-semibold">{t('planChange.desk')}</h2>
      <ul className="flex flex-col gap-2">
        {list.data.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 rounded-lg bg-white p-3">
            <p className="font-medium">
              {t('planChange.row', {
                name: r.personName,
                from: r.fromPlanName ?? t('members.noPlan'),
                to: r.toPlanName,
              })}
            </p>
            {r.commitmentEndsOn && (
              <p className="text-sm text-amber-700">
                {t('planChange.commitmentWarn', { date: formatDate(r.commitmentEndsOn) })}
              </p>
            )}
            {rejecting === r.id ? (
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  decide.mutate({ id: r.id, approve: false });
                }}
              >
                <label className="label" htmlFor={`pcn-${r.id}`}>
                  {t('planChange.rejectNote')}
                </label>
                <input
                  id={`pcn-${r.id}`}
                  className="field"
                  required
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <button className="btn-secondary" disabled={decide.isPending}>
                  {t('planChange.reject')}
                </button>
              </form>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ id: r.id, approve: true })}
                >
                  {t('planChange.approve')}
                </button>
                <button type="button" className="btn-secondary" onClick={() => setRejecting(r.id)}>
                  {t('planChange.reject')}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <ErrorMessage error={decide.error} />
    </div>
  );
}

function DueLine({ entry: e }: { entry: DeskEntry }) {
  const { t } = useTranslation();
  const late = e.status === 'overdue' || e.status === 'inactive';
  return (
    <span className={`block truncate text-sm ${late ? 'text-red-700' : 'text-slate-500'}`}>
      {e.nextDue
        ? t(late ? 'payments.overdueSince' : 'payments.dueOn', { date: formatDate(e.nextDue) })
        : t('payments.noPlanHint')}
      {e.daysLate > 0 && ` · ${t('payments.daysLate', { count: e.daysLate })}`}
    </span>
  );
}

function LastPayment({ entry: e, className = '' }: { entry: DeskEntry; className?: string }) {
  const { t } = useTranslation();
  if (!e.lastPayment) return null;
  return (
    <p className={`text-xs text-slate-500 ${className}`}>
      {t('payments.lastPayment', {
        date: formatDate(e.lastPayment.paidOn),
        amount: formatCents(e.lastPayment.amountCents),
      })}
      {e.lastPayment.methodName && ` · ${e.lastPayment.methodName}`}
    </p>
  );
}

function ChargeButton({ entry: e, onClick }: { entry: DeskEntry; onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className={e.status === 'paid' ? 'btn-secondary text-sm' : 'btn-primary text-sm'}
      onClick={onClick}
    >
      {t('payments.charge')}
    </button>
  );
}
