import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  PAYMENT_METHOD_KINDS,
  PLAN_PERIODS,
  type GymSettings,
  type MethodDetails,
  type PaymentMethod,
  type PaymentMethodInput,
  type PaymentMethodKind,
  type Plan,
  type PlanInput,
} from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';
import { formatCents } from '../../lib/format';
import { useRefreshPayments } from '../payments/PaymentsPage';
import { StaffPage } from '../staff/StaffPage';
import { TimetableEditor } from './TimetableEditor';
import { TermsEditor } from '../terms/TermsPages';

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
      <GymCard />
      <Plans />
      <TimetableEditor />
      <TermsEditor />
      <Methods />
      <div className="flex flex-col gap-3">
        <h2 className="font-medium">{t('settings.team')}</h2>
        <StaffPage embedded />
      </div>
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
  const [perWeek, setPerWeek] = useState(plan?.classesPerWeek ? String(plan.classesPerWeek) : '');
  const [commitment, setCommitment] = useState(plan?.minCommitmentMonths ?? 0);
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
      classesPerWeek: perWeek ? Number(perWeek) : null,
      minCommitmentMonths: commitment,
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
      <label className="label" htmlFor={`pw-${id}`}>
        {t('settings.classesPerWeek')}
      </label>
      <select
        id={`pw-${id}`}
        className="field"
        value={perWeek}
        onChange={(e) => setPerWeek(e.target.value)}
      >
        <option value="">—</option>
        {Array.from({ length: 7 }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
      <p className="text-sm text-slate-500">{t('settings.classesPerWeekHelp')}</p>
      <label className="label" htmlFor={`pc-${id}`}>
        {t('settings.commitment')}
      </label>
      <select
        id={`pc-${id}`}
        className="field"
        value={commitment}
        onChange={(e) => setCommitment(Number(e.target.value))}
      >
        <option value={0}>{t('settings.commitmentNone')}</option>
        {[3, 6, 12].map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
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
  const methods = useQuery({
    queryKey: ['payment-methods', 'all'],
    queryFn: () => api<PaymentMethod[]>('/payment-methods?all=1'),
  });
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <Card>
      <h2 className="font-medium">{t('settings.methods')}</h2>
      <p className="text-sm text-slate-500">{t('settings.methodsHelp')}</p>
      <ul className="divide-y divide-slate-100">
        {methods.data?.map((m) =>
          editing === m.id ? (
            <li key={m.id} className="py-2">
              <MethodForm method={m} onDone={() => setEditing(null)} />
            </li>
          ) : (
            <li key={m.id}>
              <button
                type="button"
                className="flex w-full items-baseline gap-2 py-3 text-left"
                onClick={() => setEditing(m.id)}
              >
                <span className={`flex-1 font-medium ${m.active ? '' : 'text-slate-400'}`}>
                  {m.name}
                </span>
                <span className="text-sm text-slate-500">{t(`methodKind.${m.kind}`)}</span>
                {!m.active && (
                  <span className="text-xs text-slate-400">{t('settings.inactive')}</span>
                )}
              </button>
            </li>
          ),
        )}
      </ul>
      {editing === 'new' ? (
        <MethodForm method={null} onDone={() => setEditing(null)} />
      ) : (
        <button type="button" className="btn-secondary" onClick={() => setEditing('new')}>
          {t('settings.newMethod')}
        </button>
      )}
      <ErrorMessage error={methods.error} />
    </Card>
  );
}

/** Which detail fields each kind of method shows; "other" shows them all. */
const FIELDS: Record<
  PaymentMethodKind,
  Array<'phone' | 'iban' | 'holder' | 'reference' | 'contact'>
> = {
  bizum: ['phone', 'holder', 'reference'],
  transfer: ['iban', 'holder', 'reference'],
  cash: ['contact', 'phone'],
  other: ['phone', 'iban', 'holder', 'reference', 'contact'],
};

function MethodForm({ method, onDone }: { method: PaymentMethod | null; onDone: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [name, setName] = useState(method?.name ?? '');
  const [kind, setKind] = useState<PaymentMethodKind>(method?.kind ?? 'other');
  const [active, setActive] = useState(method?.active ?? true);
  const [details, setDetails] = useState<MethodDetails>(method?.details ?? { extra: [] });
  const extra = details.extra ?? [];
  const save = useMutation({
    mutationFn: (body: PaymentMethodInput) =>
      method
        ? api<PaymentMethod>(`/payment-methods/${method.id}`, { method: 'PUT', body })
        : api<PaymentMethod>('/payment-methods', { method: 'POST', body }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['payment-methods'] });
      onDone();
    },
  });
  const id = method?.id ?? 'new';
  const setExtra = (i: number, k: 'label' | 'value', v: string) =>
    setDetails({ ...details, extra: extra.map((e, j) => (j === i ? { ...e, [k]: v } : e)) });
  return (
    <form
      className="flex flex-col gap-2 rounded-lg bg-slate-50 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({
          name,
          kind,
          active,
          // Only the fields this kind shows, and no half-filled free fields.
          details: {
            ...Object.fromEntries(FIELDS[kind].map((f) => [f, details[f]])),
            extra: extra.filter((x) => x.label.trim() && x.value.trim()),
          },
        });
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor={`mn-${id}`}>
            {t('settings.planName')}
          </label>
          <input
            id={`mn-${id}`}
            className="field"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor={`mk-${id}`}>
            {t('settings.methodKind')}
          </label>
          <select
            id={`mk-${id}`}
            className="field"
            value={kind}
            onChange={(e) => setKind(e.target.value as PaymentMethodKind)}
          >
            {PAYMENT_METHOD_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`methodKind.${k}`)}
              </option>
            ))}
          </select>
        </div>
      </div>
      {FIELDS[kind].map((f) => (
        <div key={f}>
          <label className="label" htmlFor={`md-${id}-${f}`}>
            {t(`methodDetail.${f}`)}
          </label>
          <input
            id={`md-${id}-${f}`}
            className="field"
            value={details[f] ?? ''}
            onChange={(e) => setDetails({ ...details, [f]: e.target.value })}
          />
        </div>
      ))}
      {extra.map((e, i) => (
        <div key={i} className="grid grid-cols-2 gap-2">
          <input
            className="field"
            aria-label={t('methodDetail.extraLabel')}
            placeholder={t('methodDetail.extraLabel')}
            value={e.label}
            onChange={(ev) => setExtra(i, 'label', ev.target.value)}
          />
          <input
            className="field"
            aria-label={t('methodDetail.extraValue')}
            placeholder={t('methodDetail.extraValue')}
            value={e.value}
            onChange={(ev) => setExtra(i, 'value', ev.target.value)}
          />
        </div>
      ))}
      {extra.length < 5 && (
        <button
          type="button"
          className="self-start text-sm underline"
          onClick={() => setDetails({ ...details, extra: [...extra, { label: '', value: '' }] })}
        >
          {t('methodDetail.addExtra')}
        </button>
      )}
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

/** Values the gym enters itself (they never go in the repository). */
function GymCard() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const gym = useQuery({
    queryKey: ['settings', 'gym'],
    queryFn: () => api<GymSettings>('/settings/gym'),
  });
  const [draft, setDraft] = useState<{
    name: string;
    euros: string;
    regEuros: string;
    graceDays: number;
    dueSoonDays: number;
    inactiveAfterDays: number;
  } | null>(null);
  const save = useMutation({
    mutationFn: (body: GymSettings) => api<GymSettings>('/settings/gym', { method: 'PUT', body }),
    onSuccess: async () => {
      setDraft(null);
      await qc.invalidateQueries({ queryKey: ['settings', 'gym'] });
      // The header shows the gym's name from the session.
      await qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
  if (!gym.data) return <ErrorMessage error={gym.error} />;
  const d = draft ?? {
    name: gym.data.name,
    euros: gym.data.insuranceCents === null ? '' : String(gym.data.insuranceCents / 100),
    regEuros: gym.data.registrationCents === null ? '' : String(gym.data.registrationCents / 100),
    graceDays: gym.data.graceDays,
    dueSoonDays: gym.data.dueSoonDays,
    inactiveAfterDays: gym.data.inactiveAfterDays,
  };
  return (
    <Card>
      <h2 className="font-medium">{t('settings.gym')}</h2>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({
            name: d.name,
            insuranceCents: d.euros.trim()
              ? Math.round(Number(d.euros.replace(',', '.')) * 100)
              : null,
            registrationCents: d.regEuros.trim()
              ? Math.round(Number(d.regEuros.replace(',', '.')) * 100)
              : null,
            graceDays: d.graceDays,
            dueSoonDays: d.dueSoonDays,
            inactiveAfterDays: d.inactiveAfterDays,
          });
        }}
      >
        <label className="label" htmlFor="g-name">
          {t('settings.gymName')}
        </label>
        <input
          id="g-name"
          className="field"
          required
          value={d.name}
          onChange={(e) => setDraft({ ...d, name: e.target.value })}
        />
        <label className="label" htmlFor="g-ins">
          {t('settings.insurance')}
        </label>
        <input
          id="g-ins"
          className="field"
          inputMode="decimal"
          pattern="[0-9]*([.,][0-9]{1,2})?"
          value={d.euros}
          onChange={(e) => setDraft({ ...d, euros: e.target.value })}
        />
        <p className="text-sm text-slate-500">{t('settings.insuranceHelp')}</p>
        <label className="label" htmlFor="g-reg">
          {t('settings.registration')}
        </label>
        <input
          id="g-reg"
          className="field"
          inputMode="decimal"
          pattern="[0-9]*([.,][0-9]{1,2})?"
          value={d.regEuros}
          onChange={(e) => setDraft({ ...d, regEuros: e.target.value })}
        />
        <h3 className="pt-2 font-medium">{t('settings.billing')}</h3>
        {(['graceDays', 'dueSoonDays', 'inactiveAfterDays'] as const).map((k) => (
          <div key={k}>
            <label className="label" htmlFor={`g-${k}`}>
              {t(`settings.${k}`)}
            </label>
            <input
              id={`g-${k}`}
              className="field"
              type="number"
              inputMode="numeric"
              min={k === 'inactiveAfterDays' ? 1 : 0}
              max={k === 'inactiveAfterDays' ? 365 : 60}
              required
              value={d[k]}
              onChange={(e) => setDraft({ ...d, [k]: Number(e.target.value) })}
            />
          </div>
        ))}
        <button className="btn-primary" disabled={save.isPending || !draft}>
          {t('actions.save')}
        </button>
        {save.isSuccess && !draft && (
          <p className="text-sm text-emerald-700">{t('settings.saved')}</p>
        )}
        <ErrorMessage error={save.error} />
      </form>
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
