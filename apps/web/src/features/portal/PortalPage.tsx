import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { PortalPerson, PortalView, ReportRow } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';
import { formatCents, formatDate, formatMonth } from '../../lib/format';
import { STATUS_DOT } from '../members/MembersPage';

/**
 * What a member — or a guardian, once per kid — sees: plan, next due date, history, and a form
 * to tell the desk "I paid" with a receipt. Nothing here moves money; the desk approves.
 */
export function PortalPage() {
  const { t } = useTranslation();
  const view = useQuery({ queryKey: ['portal'], queryFn: () => api<PortalView>('/portal') });
  return (
    <section className="flex flex-col gap-4 pb-8">
      <h1 className="text-2xl font-semibold">{t('portal.title')}</h1>
      <ErrorMessage error={view.error} />
      {view.data?.people.length === 0 && <p className="text-slate-600">{t('portal.none')}</p>}
      {view.data?.people.map((p) => (
        <PersonCard key={p.personId} person={p} methods={view.data.methods} />
      ))}
    </section>
  );
}

function PersonCard({
  person: p,
  methods,
}: {
  person: PortalPerson;
  methods: PortalView['methods'];
}) {
  const { t } = useTranslation();
  const [reporting, setReporting] = useState(false);
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center gap-2">
        <span
          className={`size-3 rounded-full ${STATUS_DOT[p.status]}`}
          role="img"
          aria-label={t(`payStatus.${p.status}`)}
        />
        <h2 className="flex-1 text-lg font-semibold">
          {p.firstName} {p.lastName}
        </h2>
        <span className="text-sm font-medium">{t(`payStatus.${p.status}`)}</span>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div>
          <dt className="text-slate-500">{t('portal.plan')}</dt>
          <dd className="font-medium">
            {p.planName ?? t('members.noPlan')}
            {p.feeCents !== null &&
              ` · ${t('planFee', {
                amount: formatCents(p.feeCents),
                period: t(`planPeriod.${(p.periodMonths ?? 1) as 1 | 3 | 6 | 12}`),
              })}`}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">{t('portal.nextDue')}</dt>
          <dd className="font-medium">{p.nextDue ? formatDate(p.nextDue) : '—'}</dd>
        </div>
      </dl>

      {p.feeCents !== null &&
        (reporting ? (
          <ReportForm person={p} methods={methods} onDone={() => setReporting(false)} />
        ) : (
          <button type="button" className="btn-primary" onClick={() => setReporting(true)}>
            {t('portal.report')}
          </button>
        ))}

      {p.reports.length > 0 && (
        <div>
          <h3 className="text-sm font-medium text-slate-500">{t('portal.reports')}</h3>
          <ul className="divide-y divide-slate-100">
            {p.reports.map((r) => (
              <ReportItem key={r.id} report={r} />
            ))}
          </ul>
        </div>
      )}

      <div>
        <h3 className="text-sm font-medium text-slate-500">{t('payments.history')}</h3>
        {p.payments.length === 0 && <p className="text-slate-500">{t('payments.noHistory')}</p>}
        <ul className="divide-y divide-slate-100">
          {p.payments.map((x) => (
            <li key={x.id} className="flex items-baseline gap-2 py-2 text-sm">
              <span className="flex-1">
                {t('payments.periodLabel', {
                  count: x.monthsCovered,
                  from: formatMonth(x.month),
                  extra: x.monthsCovered - 1,
                })}
              </span>
              <span className="text-slate-500">{formatDate(x.paidOn)}</span>
              <span className="tabular-nums">{formatCents(x.amountCents)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function ReportItem({ report: r }: { report: ReportRow }) {
  const { t } = useTranslation();
  return (
    <li className="flex flex-col py-2 text-sm">
      <span>
        {formatDate(r.createdAt.slice(0, 10))}
        {' · '}
        {formatCents(r.amountCents)}
        {' · '}
        {r.methodName}
        {' · '}
        <strong>{t(`portal.reportStatus.${r.status}`)}</strong>
      </span>
      {r.reviewNote && <span className="text-slate-500">{r.reviewNote}</span>}
    </li>
  );
}

function ReportForm(props: {
  person: PortalPerson;
  methods: PortalView['methods'];
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [methodId, setMethodId] = useState(props.methods[0]?.id ?? '');
  const [euros, setEuros] = useState(String((props.person.feeCents ?? 0) / 100));
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const send = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.set('personId', props.person.personId);
      form.set('methodId', methodId);
      form.set('amountCents', String(Math.round(Number(euros.replace(',', '.')) * 100)));
      if (note) form.set('note', note);
      if (file) form.set('file', file);
      return api<ReportRow>('/portal/reports', { method: 'POST', body: form });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['portal'] });
      props.onDone();
    },
  });
  const id = props.person.personId;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send.mutate();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-lg bg-slate-50 p-3">
      <p className="text-sm text-slate-600">{t('portal.reportHelp')}</p>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor={`rm-${id}`}>
            {t('payments.method')}
          </label>
          <select
            id={`rm-${id}`}
            className="field"
            value={methodId}
            onChange={(e) => setMethodId(e.target.value)}
          >
            {props.methods.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`ra-${id}`}>
            {t('payments.amount')}
          </label>
          <input
            id={`ra-${id}`}
            className="field"
            inputMode="decimal"
            required
            pattern="[0-9]+([.,][0-9]{1,2})?"
            value={euros}
            onChange={(e) => setEuros(e.target.value)}
          />
        </div>
      </div>
      <label className="label" htmlFor={`rf-${id}`}>
        {t('portal.file')}
      </label>
      <input
        id={`rf-${id}`}
        type="file"
        required
        accept="image/*,application/pdf"
        className="text-sm"
        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
      />
      <label className="label" htmlFor={`rn-${id}`}>
        {t('portal.note')}
      </label>
      <input
        id={`rn-${id}`}
        className="field"
        value={note}
        maxLength={300}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-secondary" onClick={props.onDone}>
          {t('actions.cancel')}
        </button>
        <button className="btn-primary" disabled={send.isPending || !methodId}>
          {t('portal.send')}
        </button>
      </div>
      <ErrorMessage error={send.error} />
    </form>
  );
}
