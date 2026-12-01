import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { PLAN_PERIODS, type PaymentMethod, type Plan, type PlanInput } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';
import { formatCents } from '../../lib/format';
import { useRefreshPayments } from '../payments/PaymentsPage';

type Period = (typeof PLAN_PERIODS)[number];

const Card = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
    {children}
  </div>
);

/** Admin only: plans, payment methods, the staff page and clearing the demo data. */
export function SettingsPage() {
  const { t } = useTranslation();
  return (
    <section className="flex flex-col gap-4 pb-8">
      <h1 className="text-2xl font-semibold">{t('settings.title')}</h1>
      <Plans />
      <Methods />
      <Link to="/staff" className="btn-secondary">
        {t('settings.staffLink')}
      </Link>
      <DemoData />
    </section>
  );
}

function Plans() {
  const { t } = useTranslation();
  const plans = useQuery({
    queryKey: ['plans', 'all'],
    queryFn: () => api<Plan[]>('/plans?all=1'),
  });
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <Card>
      <h2 className="font-medium">{t('settings.plans')}</h2>
      <ul className="divide-y divide-slate-100">
        {plans.data?.map((p) =>
          editing === p.id ? (
            <li key={p.id} className="py-2">
              <PlanForm plan={p} onDone={() => setEditing(null)} />
            </li>
          ) : (
            <li key={p.id}>
              <button
                type="button"
                className="flex w-full items-baseline gap-2 py-3 text-left"
                onClick={() => setEditing(p.id)}
              >
                <span className={`flex-1 font-medium ${p.active ? '' : 'text-slate-400'}`}>
                  {p.name}
                </span>
                <span className="text-sm text-slate-600 tabular-nums">
                  {t('planFee', {
                    amount: formatCents(p.feeCents),
                    period: t(`planPeriod.${p.periodMonths as Period}`),
                  })}
                </span>
                {!p.active && (
                  <span className="text-xs text-slate-400">{t('settings.inactive')}</span>
                )}
              </button>
            </li>
          ),
        )}
      </ul>
      {editing === 'new' ? (
        <PlanForm plan={null} onDone={() => setEditing(null)} />
      ) : (
        <button type="button" className="btn-secondary" onClick={() => setEditing('new')}>
          {t('settings.newPlan')}
        </button>
      )}
      <ErrorMessage error={plans.error} />
    </Card>
  );
}

function PlanForm({ plan, onDone }: { plan: Plan | null; onDone: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [name, setName] = useState(plan?.name ?? '');
  const [euros, setEuros] = useState(plan ? String(plan.feeCents / 100) : '');
  const [period, setPeriod] = useState<Period>((plan?.periodMonths as Period) ?? 1);
  const [active, setActive] = useState(plan?.active ?? true);
  const save = useMutation({
    mutationFn: (body: PlanInput) =>
      plan
        ? api<Plan>(`/plans/${plan.id}`, { method: 'PUT', body })
        : api<Plan>('/plans', { method: 'POST', body }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['plans'] });
      onDone();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({
      name,
      feeCents: Math.round(Number(euros.replace(',', '.')) * 100),
      periodMonths: period,
      active,
    });
  };
  const id = plan?.id ?? 'new';
  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-lg bg-slate-50 p-3">
      <label className="label" htmlFor={`pn-${id}`}>
        {t('settings.planName')}
      </label>
      <input
        id={`pn-${id}`}
        className="field"
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor={`pf-${id}`}>
            {t('settings.planFee')}
          </label>
          <input
            id={`pf-${id}`}
            className="field"
            inputMode="decimal"
            required
            pattern="[0-9]+([.,][0-9]{1,2})?"
            value={euros}
            onChange={(e) => setEuros(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor={`pp-${id}`}>
            {t('settings.planPeriod')}
          </label>
          <select
            id={`pp-${id}`}
            className="field"
            value={period}
            onChange={(e) => setPeriod(Number(e.target.value) as Period)}
          >
            {PLAN_PERIODS.map((n) => (
              <option key={n} value={n}>
                {t(`planPeriod.${n}`)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        {t('settings.active')}
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-secondary" onClick={onDone}>
          {t('actions.cancel')}
        </button>
        <button className="btn-primary" disabled={save.isPending}>
          {t('actions.save')}
        </button>
      </div>
      <ErrorMessage error={save.error} />
    </form>
  );
}

function Methods() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const methods = useQuery({
    queryKey: ['payment-methods', 'all'],
    queryFn: () => api<PaymentMethod[]>('/payment-methods?all=1'),
  });
  const [name, setName] = useState('');
  const save = useMutation({
    mutationFn: (v: { id?: string; name: string; active: boolean }) =>
      v.id
        ? api<PaymentMethod>(`/payment-methods/${v.id}`, {
            method: 'PUT',
            body: { name: v.name, active: v.active },
          })
        : api<PaymentMethod>('/payment-methods', { method: 'POST', body: { name: v.name } }),
    onSuccess: async () => {
      setName('');
      await qc.invalidateQueries({ queryKey: ['payment-methods'] });
    },
  });
  return (
    <Card>
      <h2 className="font-medium">{t('settings.methods')}</h2>
      <p className="text-sm text-slate-500">{t('settings.methodsHelp')}</p>
      <ul className="divide-y divide-slate-100">
        {methods.data?.map((m) => (
          <li key={m.id} className="flex items-center gap-2 py-2">
            <span className={`flex-1 ${m.active ? '' : 'text-slate-400'}`}>{m.name}</span>
            <button
              type="button"
              className="btn-secondary text-sm"
              disabled={save.isPending}
              onClick={() => save.mutate({ id: m.id, name: m.name, active: !m.active })}
            >
              {m.active ? t('settings.deactivate') : t('settings.activate')}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ name, active: true });
        }}
      >
        <input
          className="field flex-1"
          required
          aria-label={t('settings.newMethod')}
          placeholder={t('settings.newMethod')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="btn-primary" disabled={save.isPending}>
          {t('actions.add')}
        </button>
      </form>
      <ErrorMessage error={save.error ?? methods.error} />
    </Card>
  );
}

function DemoData() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const refresh = useRefreshPayments();
  const [confirming, setConfirming] = useState(false);
  const purge = useMutation({
    mutationFn: () =>
      api<{ people: number; payments: number; attendance: number; logins: number }>(
        '/demo-data/purge',
        { method: 'POST' },
      ),
    onSuccess: async () => {
      setConfirming(false);
      await refresh();
      await qc.invalidateQueries({ queryKey: ['classes'] });
    },
  });
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
      <h2 className="font-medium text-red-900">{t('settings.demo')}</h2>
      <p className="text-sm text-red-900">{t('settings.demoHelp')}</p>
      {purge.data ? (
        <p className="font-medium">{t('settings.demoDone', purge.data)}</p>
      ) : confirming ? (
        <>
          <p className="font-medium text-red-900">{t('settings.demoConfirm')}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary" onClick={() => setConfirming(false)}>
              {t('actions.cancel')}
            </button>
            <button
              type="button"
              className="btn bg-red-700 text-white"
              disabled={purge.isPending}
              onClick={() => purge.mutate()}
            >
              {t('settings.demoConfirmYes')}
            </button>
          </div>
        </>
      ) : (
        <button type="button" className="btn-secondary" onClick={() => setConfirming(true)}>
          {t('settings.demoDelete')}
        </button>
      )}
      <ErrorMessage error={purge.error} />
    </div>
  );
}
