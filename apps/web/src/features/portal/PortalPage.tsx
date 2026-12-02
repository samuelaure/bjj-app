import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  ChangePassword,
  PendingTerms,
  MethodDetails,
  PortalPerson,
  PortalView,
  Profile,
  ProfileInput,
  ReportRow,
} from '@bjj/shared';
import { useNavigate } from 'react-router';
import { BeltBadge } from '../../components/BeltBadge';
import { QrCode } from '../../components/QrCode';
import { ExtrasLine } from '../../components/ExtrasLine';
import { QrScanner } from '../../components/QrScanner';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';
import { formatCents, formatDate, formatMonth } from '../../lib/format';
import { STATUS_DOT } from '../members/MembersPage';
import { TermsGate } from '../terms/TermsPages';
import { FeedbackForm } from '../feedback/FeedbackPages';

/**
 * What a member — or a guardian, once per kid — sees: belt, plan, next due date, history, and a
 * form to tell the desk "I've paid". Nothing here moves money; the desk confirms. Reporting does
 * not depend on having a plan: on 2026-12-02 none of the first real members had one yet, and the
 * button was hidden, so the gym could not find it.
 */
export function PortalPage() {
  const { t } = useTranslation();
  const view = useQuery({ queryKey: ['portal'], queryFn: () => api<PortalView>('/portal') });
  // Conditions first: nothing else of the portal until every pending text is accepted.
  const terms = useQuery({
    queryKey: ['portal', 'terms'],
    queryFn: () => api<PendingTerms[]>('/portal/terms'),
  });
  if (terms.data && terms.data.length > 0) return <TermsGate pending={terms.data} />;
  return (
    <section className="flex flex-col gap-4 pb-8">
      <h1 className="text-2xl font-semibold">{t('portal.title')}</h1>
      <ErrorMessage error={view.error} />
      {view.data?.people.length === 0 && <p className="text-slate-600">{t('portal.none')}</p>}
      {view.data && view.data.people.length > 0 && <ScanEntry />}
      {view.data?.people.map((p) => (
        <PersonCard
          key={p.personId}
          person={p}
          methods={view.data.methods}
          plans={view.data.plans}
        />
      ))}
      {view.data && view.data.people.length > 0 && <FeedbackForm />}
      <ProfileCard />
    </section>
  );
}

function PersonCard({
  person: p,
  methods,
  plans,
}: {
  person: PortalPerson;
  methods: PortalView['methods'];
  plans: PortalView['plans'];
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
      <dl className="grid grid-cols-2 gap-3 text-sm">
        {p.belt && (
          <div className="col-span-2">
            <dt className="text-slate-500">{t('portal.belt')}</dt>
            <dd className="flex items-center gap-2 font-medium">
              <BeltBadge belt={p.belt} stripes={p.stripes} />
              {t('beltLabel', { belt: t(`belts.${p.belt}`).toLowerCase(), count: p.stripes })}
            </dd>
          </div>
        )}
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
      {p.feeCents === null && <p className="text-sm text-slate-500">{t('portal.noPlanHint')}</p>}
      <ExtrasLine extras={p.extras} commitmentEndsOn={p.planChange?.commitmentEndsOn ?? null} />
      <PlanChange person={p} plans={plans} />
      <details className="rounded-lg bg-slate-50 p-3">
        <summary className="cursor-pointer font-medium">{t('portal.myQr')}</summary>
        <div className="flex flex-col items-center gap-2 pt-3">
          <QrCode value={p.checkinToken} />
          <p className="text-center text-sm text-slate-500">{t('portal.myQrHelp')}</p>
        </div>
      </details>

      {reporting ? (
        <ReportForm person={p} methods={methods} onDone={() => setReporting(false)} />
      ) : (
        <button type="button" className="btn-primary" onClick={() => setReporting(true)}>
          {t('portal.report')}
        </button>
      )}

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

/** The details a member needs to pay with the chosen method, as the gym entered them. */
export function MethodDetailsList({ details }: { details: MethodDetails }) {
  const { t } = useTranslation();
  const rows: Array<[string, string]> = [];
  for (const key of ['phone', 'iban', 'holder', 'reference', 'contact'] as const) {
    const v = details[key];
    if (v) rows.push([t(`methodDetail.${key}`), v]);
  }
  for (const e of details.extra ?? []) rows.push([e.label, e.value]);
  if (rows.length === 0) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg bg-white p-3 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-slate-500">{label}</dt>
          <dd className="font-medium break-all select-all">{value}</dd>
        </div>
      ))}
    </dl>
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
  const [euros, setEuros] = useState(
    props.person.feeCents ? String(props.person.feeCents / 100) : '',
  );
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const method = props.methods.find((m) => m.id === methodId);
  const cash = method?.kind === 'cash';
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
      {method && (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">{t('payments.methodDetails')}</p>
          <MethodDetailsList details={method.details} />
        </div>
      )}
      <label className="label" htmlFor={`rf-${id}`}>
        {cash ? t('payments.receiptOptional') : t('portal.file')}
      </label>
      <input
        id={`rf-${id}`}
        type="file"
        required={!cash}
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
          {t('payments.paidIt')}
        </button>
      </div>
      <ErrorMessage error={send.error} />
    </form>
  );
}

/** Own contact details (record and login together) and password change. */
function ProfileCard() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const profile = useQuery({
    queryKey: ['portal', 'profile'],
    queryFn: () => api<Profile>('/portal/profile'),
  });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ProfileInput | null>(null);
  const [pw, setPw] = useState<ChangePassword>({ current: '', password: '' });
  const save = useMutation({
    mutationFn: (body: ProfileInput) => api<Profile>('/portal/profile', { method: 'PUT', body }),
    onSuccess: async () => {
      setEditing(false);
      await qc.invalidateQueries({ queryKey: ['portal'] });
    },
  });
  const change = useMutation({
    mutationFn: () => api<void>('/auth/password/change', { method: 'POST', body: pw }),
    onSuccess: () => setPw({ current: '', password: '' }),
  });
  const p = profile.data;
  if (!p) return <ErrorMessage error={profile.error} />;
  const d = draft ?? { ...p, email: p.email ?? '', phone: p.phone ?? '' };
  const set = (k: keyof ProfileInput, v: string) => setDraft({ ...d, [k]: v });

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="font-semibold">{t('portal.profile')}</h2>
      {editing ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(d);
          }}
        >
          {(['firstName', 'lastName', 'email', 'phone'] as const).map((k) => (
            <div key={k}>
              <label className="label" htmlFor={`pf-${k}`}>
                {t(`members.${k}`)}
              </label>
              <input
                id={`pf-${k}`}
                className="field"
                type={k === 'email' ? 'email' : k === 'phone' ? 'tel' : 'text'}
                required={k !== 'phone'}
                value={d[k] ?? ''}
                onChange={(e) => set(k, e.target.value)}
              />
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary" onClick={() => setEditing(false)}>
              {t('actions.cancel')}
            </button>
            <button className="btn-primary" disabled={save.isPending}>
              {t('actions.save')}
            </button>
          </div>
          <ErrorMessage error={save.error} />
        </form>
      ) : (
        <>
          <p className="text-sm">
            {p.firstName} {p.lastName}
            {p.email && ` · ${p.email}`}
            {p.phone && ` · ${p.phone}`}
          </p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setDraft(null);
              setEditing(true);
            }}
          >
            {t('portal.editProfile')}
          </button>
        </>
      )}

      <form
        className="flex flex-col gap-2 border-t border-slate-100 pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          change.mutate();
        }}
      >
        <h3 className="text-sm font-medium">{t('portal.password')}</h3>
        <label className="label" htmlFor="pw-current">
          {t('portal.currentPassword')}
        </label>
        <input
          id="pw-current"
          className="field"
          type="password"
          autoComplete="current-password"
          required
          value={pw.current}
          onChange={(e) => setPw({ ...pw, current: e.target.value })}
        />
        <label className="label" htmlFor="pw-new">
          {t('portal.newPassword')}
        </label>
        <input
          id="pw-new"
          className="field"
          type="password"
          autoComplete="new-password"
          required
          minLength={12}
          value={pw.password}
          onChange={(e) => setPw({ ...pw, password: e.target.value })}
        />
        <button className="btn-secondary" disabled={change.isPending}>
          {t('portal.password')}
        </button>
        {change.isSuccess && (
          <p className="text-sm text-emerald-700">{t('portal.passwordChanged')}</p>
        )}
        <ErrorMessage error={change.error} />
      </form>
    </div>
  );
}

/**
 * "Scan entry": reads the reception QR (a URL ending in /checkin?code=…) and opens the check-in
 * page, which marks attendance in the class running now. Same record as the other two ways.
 */
function ScanEntry() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [wrong, setWrong] = useState(false);
  return open ? (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-slate-600">{t('portal.scanEntryHelp')}</p>
      <QrScanner
        onCode={(text) => {
          let code: string | null = null;
          try {
            const url = new URL(text);
            if (url.origin === window.location.origin && url.pathname === '/checkin') {
              code = url.searchParams.get('code');
            }
          } catch {
            code = null;
          }
          if (code) void navigate(`/checkin?code=${encodeURIComponent(code)}`);
          else setWrong(true);
        }}
        onClose={() => setOpen(false)}
      />
      {wrong && <p className="text-sm text-red-700">{t('portal.notEntryQr')}</p>}
    </div>
  ) : (
    <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
      {t('portal.scanEntry')}
    </button>
  );
}

/** Ask for another plan; the desk approves and it applies from the next charge. */
function PlanChange({ person, plans }: { person: PortalPerson; plans: PortalView['plans'] }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const options = plans.filter((x) => x.id !== person.planId);
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(options[0]?.id ?? '');
  const send = useMutation({
    mutationFn: () =>
      api<void>('/portal/plan-change', {
        method: 'POST',
        body: { personId: person.personId, toPlanId: to },
      }),
    onSuccess: async () => {
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['portal'] });
    },
  });
  if (person.planChange) {
    return (
      <p className="text-sm text-sky-700">
        {t('planChange.pending', { plan: person.planChange.toPlanName })}
      </p>
    );
  }
  if (options.length === 0) return null;
  return open ? (
    <form
      className="flex flex-col gap-2 rounded-lg bg-slate-50 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        send.mutate();
      }}
    >
      <p className="text-sm text-slate-600">{t('planChange.help')}</p>
      <label className="label" htmlFor={`pcto-${person.personId}`}>
        {t('planChange.to')}
      </label>
      <select
        id={`pcto-${person.personId}`}
        className="field"
        value={to}
        onChange={(e) => setTo(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {`${o.name} · ${formatCents(o.feeCents)} ${t(`planPeriod.${o.periodMonths as 1 | 3 | 6 | 12}`)}${o.minCommitmentMonths ? ` · ${t('settings.commitmentShort', { count: o.minCommitmentMonths })}` : ''}`}
          </option>
        ))}
      </select>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
          {t('actions.cancel')}
        </button>
        <button className="btn-primary" disabled={send.isPending || !to}>
          {t('planChange.send')}
        </button>
      </div>
      <ErrorMessage error={send.error} />
    </form>
  ) : (
    <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
      {t('planChange.title')}
    </button>
  );
}
