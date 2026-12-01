import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { MonthStatus, MonthStatusEntry, PaymentRow, RecordPayment } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';
import { formatCents, formatDate, formatMonth } from '../../lib/format';
import { useSearchParams } from 'react-router';
import { MEMBERS_KEY, STATUS_DOT } from '../members/MembersPage';

const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
};

type Filter = 'pending' | 'paid' | 'all';

/**
 * Who still owes, one tap to record the cash, one to undo a mistake. Defaults to the current
 * month; `?month=YYYY-MM` (arrows, or the owner summary's link) shows an earlier one so arrears
 * can be collected too — the API accepts any month, only the future is hidden here.
 */
export function PaymentsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const month = params.get('month');
  const status = useQuery({
    queryKey: ['payments', month ?? 'current'],
    queryFn: () => api<MonthStatus>(month ? `/payments?month=${month}` : '/payments'),
  });

  const [filter, setFilter] = useState<Filter>('pending');
  const [open, setOpen] = useState<string | null>(null);
  const goTo = (m: string) => {
    setOpen(null);
    setParams({ month: m }, { replace: true });
  };

  const refresh = async () => {
    setOpen(null);
    await qc.invalidateQueries({ queryKey: ['payments'] });
    await qc.invalidateQueries({ queryKey: MEMBERS_KEY });
  };

  const entries = status.data?.entries ?? [];
  const paid = entries.filter((e) => e.status === 'paid').length;
  const pending = entries.filter((e) => e.status === 'pending').length;
  const visible = entries.filter((e) =>
    filter === 'all' ? true : filter === 'paid' ? e.status === 'paid' : e.status === 'pending',
  );

  const filters: Array<[Filter, string]> = [
    ['pending', t('payments.filterPending')],
    ['paid', t('payments.filterPaid')],
    ['all', t('payments.filterAll')],
  ];

  return (
    <section className="flex flex-col gap-3">
      <div className="sticky top-0 z-10 -mx-4 flex flex-col gap-2 bg-slate-50/95 px-4 pt-1 pb-2 backdrop-blur">
        <h1 className="text-2xl font-semibold">{t('payments.title')}</h1>
        {status.data && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-secondary min-w-11 px-0"
              aria-label={t('payments.previousMonth')}
              onClick={() => goTo(shiftMonth(status.data.month, -1))}
            >
              {'‹'}
            </button>
            <p className="min-w-0 flex-1 text-center text-slate-500">
              <span className="block font-medium text-slate-800">
                {formatMonth(status.data.month)}
              </span>
              <span className="block text-sm">{t('payments.monthSummary', { paid, pending })}</span>
            </p>
            <button
              type="button"
              className="btn-secondary min-w-11 px-0"
              aria-label={t('payments.nextMonth')}
              disabled={status.data.isCurrent}
              onClick={() => goTo(shiftMonth(status.data.month, 1))}
            >
              {'›'}
            </button>
          </div>
        )}
        <div className="flex gap-2">
          {filters.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={`min-h-9 rounded-full px-3 text-sm font-medium ${filter === value ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <ErrorMessage error={status.error} />
      {status.data && visible.length === 0 && (
        <p className="py-8 text-center text-slate-500">{t('payments.noneInFilter')}</p>
      )}

      <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {visible.map((e) => (
          <li key={e.personId} className="flex flex-col gap-2 px-3 py-3">
            <div className="flex items-center gap-3">
              <span
                className={`size-2.5 shrink-0 rounded-full ${STATUS_DOT[e.status]}`}
                role="img"
                aria-label={t(`payStatus.${e.status}`)}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {e.firstName} {e.lastName}
                </span>
                <span className="block truncate text-sm text-slate-500">
                  {e.payment
                    ? t('payments.paidOn', { date: formatDate(e.payment.paidOn) })
                    : (e.planName ?? t('payments.noPlanHint'))}
                </span>
              </span>
              {e.payment ? (
                <button
                  type="button"
                  className="btn-secondary text-sm"
                  onClick={() => setOpen(open === e.personId ? null : e.personId)}
                >
                  {t('payments.void')}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary text-sm"
                  onClick={() => setOpen(open === e.personId ? null : e.personId)}
                >
                  {t('payments.charge', { amount: formatCents(e.monthlyFeeCents ?? 0) })}
                </button>
              )}
            </div>
            {open === e.personId &&
              (e.payment ? (
                <VoidForm payment={e.payment} onDone={refresh} />
              ) : (
                <ChargeForm entry={e} month={status.data!.month} onDone={refresh} />
              ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ChargeForm(props: {
  entry: MonthStatusEntry;
  month: string;
  onDone: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [euros, setEuros] = useState(((props.entry.monthlyFeeCents ?? 0) / 100).toString());
  const charge = useMutation({
    mutationFn: (body: RecordPayment) => api<PaymentRow>('/payments', { method: 'POST', body }),
    onSuccess: props.onDone,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Typed with a comma on Spanish keyboards ("55,50"); cents as an integer, never a float sum.
    const cents = Math.round(Number(euros.replace(',', '.')) * 100);
    charge.mutate({ personId: props.entry.personId, month: props.month, amountCents: cents });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-lg bg-slate-50 p-3">
      <p className="text-sm font-medium">{t('payments.chargeTitle')}</p>
      <div className="flex items-end gap-2">
        <div className="flex-1">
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
        <button className="btn-primary" disabled={charge.isPending}>
          {t('actions.confirm')}
        </button>
      </div>
      <ErrorMessage error={charge.error} />
    </form>
  );
}

function VoidForm(props: { payment: PaymentRow; onDone: () => Promise<void> }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const voidIt = useMutation({
    mutationFn: () =>
      api<void>(`/payments/${props.payment.id}/void`, { method: 'POST', body: { reason } }),
    onSuccess: props.onDone,
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        voidIt.mutate();
      }}
      className="flex flex-col gap-2 rounded-lg bg-red-50 p-3"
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
      <button className="btn self-start bg-red-700 text-white" disabled={voidIt.isPending}>
        {t('payments.voidConfirm')}
      </button>
      <ErrorMessage error={voidIt.error} />
    </form>
  );
}
