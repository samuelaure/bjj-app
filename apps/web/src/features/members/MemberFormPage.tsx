import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import {
  beltsFor,
  MAX_STRIPES,
  type Belt,
  type GuardianInput,
  type Member,
  type MemberInput,
  type MemberKind,
  type PasswordLinkResponse,
  type PaymentRow,
  type Plan,
} from '@bjj/shared';
import { BeltBadge } from '../../components/BeltBadge';
import { QrCode } from '../../components/QrCode';
import { ExtrasLine } from '../../components/ExtrasLine';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';
import { formatCents, formatDate, formatMonth } from '../../lib/format';
import { useRefreshPayments, VoidForm } from '../payments/PaymentsPage';
import { useSession } from '../auth/session';
import { MEMBERS_KEY } from './MembersPage';

type GuardianDraft = { firstName: string; lastName: string; phone: string; email: string };
type Draft = {
  kind: MemberKind;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  birthDate: string;
  belt: Belt;
  stripes: number;
  planId: string;
  billingDay: number;
  guardian: GuardianDraft;
};

/** New members fall due on the day they join (capped at 28, which every month has). */
const todayDay = () => Math.min(28, new Date().getDate());

const emptyGuardian: GuardianDraft = { firstName: '', lastName: '', phone: '', email: '' };

function draftFrom(m: Member | undefined): Draft {
  if (!m) {
    return {
      kind: 'adult',
      firstName: '',
      lastName: '',
      phone: '',
      email: '',
      birthDate: '',
      belt: 'white',
      stripes: 0,
      planId: '',
      billingDay: todayDay(),
      guardian: emptyGuardian,
    };
  }
  return {
    kind: m.kind,
    firstName: m.firstName,
    lastName: m.lastName,
    phone: m.phone ?? '',
    email: m.email ?? '',
    birthDate: m.birthDate ?? '',
    belt: m.belt,
    stripes: m.stripes,
    planId: m.planId ?? '',
    billingDay: m.billingDay ?? todayDay(),
    guardian: m.guardian
      ? {
          firstName: m.guardian.firstName,
          lastName: m.guardian.lastName,
          phone: m.guardian.phone ?? '',
          email: m.guardian.email ?? '',
        }
      : emptyGuardian,
  };
}

/** /members/new and /members/:id. Loads the member first so the form starts from saved data. */
export function MemberFormPage() {
  const { id } = useParams();
  const member = useQuery({
    queryKey: [...MEMBERS_KEY, id],
    queryFn: () => api<Member>(`/members/${id}`),
    enabled: Boolean(id),
  });
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api<Plan[]>('/plans') });
  const me = useSession();
  const desk = me.gym?.roles.some((r) => r === 'admin' || r === 'reception') ?? false;

  if (id && member.isPending) return null;
  if (member.error || plans.error) return <ErrorMessage error={member.error ?? plans.error} />;
  if (!plans.data) return null;
  // key: a fresh form per member, so navigating between members never keeps stale input.
  return (
    <>
      {/* The key includes the saved e-mails: "create access" stores the e-mail on the record, and
          a form still holding the old empty field would wipe it on the next save (2026-12-02). */}
      <MemberForm
        key={`${id ?? 'new'}|${member.data?.email ?? ''}|${member.data?.guardian?.email ?? ''}`}
        member={member.data}
        plans={plans.data}
      />
      {member.data && desk && <MemberAccount member={member.data} />}
    </>
  );
}

function MemberForm({ member, plans }: { member: Member | undefined; plans: Plan[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const me = useSession();
  const canEdit = me.gym?.roles.some((r) => r === 'admin' || r === 'reception') ?? false;
  const [d, setD] = useState<Draft>(() => draftFrom(member));
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setD((cur) => ({ ...cur, [key]: value }));
  const setG = (key: keyof GuardianDraft, value: string) =>
    setD((cur) => ({ ...cur, guardian: { ...cur.guardian, [key]: value } }));

  const save = useMutation({
    mutationFn: (body: MemberInput) =>
      member
        ? api<Member>(`/members/${member.id}`, { method: 'PUT', body })
        : api<Member>('/members', { method: 'POST', body }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: MEMBERS_KEY });
      await qc.invalidateQueries({ queryKey: ['payments'] });
      void navigate('/members');
    },
  });

  // Switching adult ↔ kid changes the belt progression; keep the belt if it exists in both.
  const changeKind = (kind: MemberKind) =>
    setD((cur) => ({
      ...cur,
      kind,
      belt: beltsFor(kind).includes(cur.belt) ? cur.belt : 'white',
    }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const guardian: GuardianInput | null = d.kind === 'kid' ? d.guardian : null;
    save.mutate({
      kind: d.kind,
      firstName: d.firstName,
      lastName: d.lastName,
      phone: d.phone,
      email: d.email,
      birthDate: d.birthDate,
      belt: d.belt,
      stripes: d.stripes,
      planId: d.planId || null,
      billingDay: d.planId ? d.billingDay : null,
      guardian,
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5 pb-8">
      <div className="flex items-center gap-2">
        <button type="button" className="btn-secondary" onClick={() => void navigate('/members')}>
          {t('actions.back')}
        </button>
        <h1 className="text-xl font-semibold">
          {member ? t('members.editTitle') : t('members.new')}
        </h1>
        {member?.archived && (
          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs">
            {t('members.archivedBadge')}
          </span>
        )}
        {member?.isDemo && (
          <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs text-violet-800">
            {t('members.demoBadge')}
          </span>
        )}
      </div>
      {member && <ExtrasLine extras={member.extras} commitmentEndsOn={member.commitmentEndsOn} />}
      {member && member.nextDue && (
        <p className="text-sm text-slate-600">
          {t('members.statusLine', {
            status: t(`payStatus.${member.paymentStatus}`),
            date: formatDate(member.nextDue),
          })}
        </p>
      )}

      <fieldset disabled={!canEdit} className="flex flex-col gap-5">
        <fieldset>
          <legend className="label">{t('members.kind')}</legend>
          <div className="grid grid-cols-2 gap-2">
            {(['adult', 'kid'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={d.kind === k}
                onClick={() => changeKind(k)}
                className={`btn ${d.kind === k ? 'bg-slate-900 text-white' : 'border border-slate-300 bg-white'}`}
              >
                {k === 'adult' ? t('members.kindAdult') : t('members.kindKid')}
              </button>
            ))}
          </div>
        </fieldset>

        <Card>
          <Field id="m-first" label={t('members.firstName')}>
            <input
              id="m-first"
              className="field"
              required
              autoComplete="off"
              value={d.firstName}
              onChange={(e) => set('firstName', e.target.value)}
            />
          </Field>
          <Field id="m-last" label={t('members.lastName')}>
            <input
              id="m-last"
              className="field"
              required
              autoComplete="off"
              value={d.lastName}
              onChange={(e) => set('lastName', e.target.value)}
            />
          </Field>
          <Field id="m-phone" label={t('members.phone')} optional>
            <input
              id="m-phone"
              className="field"
              type="tel"
              inputMode="tel"
              value={d.phone}
              onChange={(e) => set('phone', e.target.value)}
            />
          </Field>
          <Field id="m-email" label={t('members.email')} optional>
            <input
              id="m-email"
              className="field"
              type="email"
              inputMode="email"
              value={d.email}
              onChange={(e) => set('email', e.target.value)}
            />
          </Field>
          <Field id="m-birth" label={t('members.birthDate')} optional>
            <input
              id="m-birth"
              className="field"
              type="date"
              value={d.birthDate}
              onChange={(e) => set('birthDate', e.target.value)}
            />
          </Field>
        </Card>

        <Card>
          <Field id="m-belt" label={t('members.belt')}>
            <div className="flex items-center gap-3">
              <select
                id="m-belt"
                className="field"
                value={d.belt}
                onChange={(e) => set('belt', e.target.value as Belt)}
              >
                {beltsFor(d.kind).map((b) => (
                  <option key={b} value={b}>
                    {t(`belts.${b}`)}
                  </option>
                ))}
              </select>
              <BeltBadge belt={d.belt} stripes={d.stripes} />
            </div>
          </Field>
          <fieldset>
            <legend className="label">{t('members.stripes')}</legend>
            <div className="grid grid-cols-5 gap-2">
              {Array.from({ length: MAX_STRIPES + 1 }, (_, n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={d.stripes === n}
                  onClick={() => set('stripes', n)}
                  className={`btn px-0 ${d.stripes === n ? 'bg-slate-900 text-white' : 'border border-slate-300 bg-white'}`}
                >
                  {n}
                </button>
              ))}
            </div>
          </fieldset>
          <Field id="m-plan" label={t('members.plan')}>
            <select
              id="m-plan"
              className="field"
              value={d.planId}
              onChange={(e) => set('planId', e.target.value)}
            >
              <option value="">{t('members.noPlan')}</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {`${p.name} · ${formatCents(p.feeCents)} ${t(`planPeriod.${p.periodMonths as 1 | 3 | 6 | 12}`)}`}
                </option>
              ))}
            </select>
          </Field>
          {d.planId && (
            <Field id="m-billing" label={t('members.billingDay')}>
              <select
                id="m-billing"
                className="field"
                value={d.billingDay}
                onChange={(e) => set('billingDay', Number(e.target.value))}
              >
                {Array.from({ length: 28 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-sm text-slate-500">{t('members.billingDayHelp')}</p>
            </Field>
          )}
        </Card>

        {d.kind === 'kid' && (
          <Card>
            <div>
              <h2 className="font-medium">{t('members.guardian')}</h2>
              <p className="text-sm text-slate-500">{t('members.guardianHelp')}</p>
            </div>
            <Field id="g-first" label={t('members.firstName')}>
              <input
                id="g-first"
                className="field"
                required
                autoComplete="off"
                value={d.guardian.firstName}
                onChange={(e) => setG('firstName', e.target.value)}
              />
            </Field>
            <Field id="g-last" label={t('members.lastName')}>
              <input
                id="g-last"
                className="field"
                required
                autoComplete="off"
                value={d.guardian.lastName}
                onChange={(e) => setG('lastName', e.target.value)}
              />
            </Field>
            <Field id="g-phone" label={t('members.phone')} optional>
              <input
                id="g-phone"
                className="field"
                type="tel"
                inputMode="tel"
                value={d.guardian.phone}
                onChange={(e) => setG('phone', e.target.value)}
              />
            </Field>
            <Field id="g-email" label={t('members.email')} optional>
              <input
                id="g-email"
                className="field"
                type="email"
                inputMode="email"
                value={d.guardian.email}
                onChange={(e) => setG('email', e.target.value)}
              />
            </Field>
          </Card>
        )}
      </fieldset>

      <ErrorMessage error={save.error} />
      {canEdit && (
        <button
          className="btn-primary sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] shadow-lg"
          disabled={save.isPending}
        >
          {t('actions.save')}
        </button>
      )}
    </form>
  );
}

function Card({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4">
      {children}
    </div>
  );
}

function Field(props: { id: string; label: string; optional?: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div>
      <label className="label" htmlFor={props.id}>
        {props.label}
        {props.optional && (
          <span className="font-normal text-slate-400"> {t('members.optional')}</span>
        )}
      </label>
      {props.children}
    </div>
  );
}

/** Below the form, desk only: payment history, portal login and archive/restore. */
function MemberAccount({ member }: { member: Member }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const refresh = useRefreshPayments();
  const history = useQuery({
    queryKey: ['payments', 'person', member.id],
    queryFn: () => api<PaymentRow[]>(`/payments/person/${member.id}`),
  });
  const [voiding, setVoiding] = useState<string | null>(null);
  const [email, setEmail] = useState(
    member.kind === 'kid' ? (member.guardian?.email ?? '') : (member.email ?? ''),
  );
  const access = useMutation({
    mutationFn: () =>
      api<PasswordLinkResponse>(`/members/${member.id}/portal-access`, {
        method: 'POST',
        body: { email },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: MEMBERS_KEY }),
  });
  const archive = useMutation({
    mutationFn: () =>
      api<Member>(`/members/${member.id}/${member.archived ? 'restore' : 'archive'}`, {
        method: 'POST',
      }),
    onSuccess: async () => {
      await refresh();
      void navigate('/members');
    },
  });

  return (
    <div className="flex flex-col gap-5 pb-8">
      <Card>
        <h2 className="font-medium">{t('payments.history')}</h2>
        {history.data?.length === 0 && <p className="text-slate-500">{t('payments.noHistory')}</p>}
        <ul className="divide-y divide-slate-100">
          {history.data?.map((p) => (
            <li key={p.id} className="flex flex-col gap-1 py-2">
              <div className="flex items-baseline gap-2">
                <span
                  className={`flex-1 font-medium ${p.voided ? 'text-slate-400 line-through' : ''} ${p.kind !== 'payment' ? 'italic' : ''}`}
                >
                  {t('payments.periodLabel', {
                    count: p.monthsCovered,
                    from: formatMonth(p.month),
                    extra: p.monthsCovered - 1,
                  })}
                </span>
                <span className="tabular-nums">{formatCents(p.amountCents)}</span>
              </div>
              <span className="text-sm text-slate-500">
                {p.kind === 'waiver'
                  ? t('payments.waived', { reason: p.reason })
                  : p.kind === 'pause'
                    ? t('payments.paused', { reason: p.reason })
                    : t('payments.paidOn', { date: formatDate(p.paidOn) })}
                {p.kind === 'payment' &&
                  p.concept !== 'membership' &&
                  ` · ${t(`paymentConcept.${p.concept}`)}`}
                {p.methodName && ` · ${p.methodName}`}
              </span>
              {p.voided ? (
                <span className="text-sm text-slate-500">
                  {t('payments.voided', { reason: p.voidReason })}
                </span>
              ) : voiding === p.id ? (
                <VoidForm
                  path={
                    p.kind === 'payment'
                      ? `/payments/${p.id}/void`
                      : `/payments/adjustments/${p.id}/void`
                  }
                  payment={p}
                  onDone={async () => {
                    setVoiding(null);
                    await refresh();
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="self-start text-sm text-slate-600 underline"
                  onClick={() => setVoiding(p.id)}
                >
                  {t('payments.void')}
                </button>
              )}
            </li>
          ))}
        </ul>
        <ErrorMessage error={history.error} />
      </Card>

      {member.planId && <MembershipActions member={member} />}

      <Card>
        <h2 className="font-medium">{t('members.qr')}</h2>
        <div className="flex flex-col items-center gap-2">
          <QrCode value={member.checkinToken} />
          <p className="text-sm font-medium">
            {member.firstName} {member.lastName}
          </p>
          <button type="button" className="btn-secondary" onClick={() => window.print()}>
            {t('members.printQr')}
          </button>
        </div>
      </Card>

      <Card>
        <h2 className="font-medium">{t('members.portal')}</h2>
        <p className="text-sm text-slate-500">
          {member.kind === 'kid' ? t('members.portalHelpKid') : t('members.portalHelpAdult')}
        </p>
        {member.hasPortal && !access.data && (
          <p className="text-sm font-medium text-emerald-700">{t('members.portalActive')}</p>
        )}
        {!member.hasPortal && !access.data && (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              access.mutate();
            }}
          >
            <Field id="p-email" label={t('members.portalEmail')}>
              <input
                id="p-email"
                className="field"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <button className="btn-secondary" disabled={access.isPending}>
              {t('members.portalCreate')}
            </button>
          </form>
        )}
        {access.data &&
          (access.data.url ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm">{t('members.portalLink')}</p>
              <input className="field text-xs" readOnly value={access.data.url} />
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void navigator.clipboard?.writeText(access.data.url ?? '')}
              >
                {t('actions.copy')}
              </button>
            </div>
          ) : (
            <p className="text-sm">{t('members.portalExisting')}</p>
          ))}
        <ErrorMessage error={access.error} />
      </Card>

      <button
        type="button"
        className="btn-secondary"
        disabled={archive.isPending}
        onClick={() => {
          if (member.archived || window.confirm(t('members.archiveConfirm'))) archive.mutate();
        }}
      >
        {member.archived ? t('members.restore') : t('members.archive')}
      </button>
      <ErrorMessage error={archive.error} />
    </div>
  );
}

/** Reactivate (billing restarts today, earlier unpaid months "not charged") and pause. */
function MembershipActions({ member }: { member: Member }) {
  const { t } = useTranslation();
  const refresh = useRefreshPayments();
  const [open, setOpen] = useState<'reactivate' | 'pause' | null>(null);
  const [reason, setReason] = useState('');
  const thisMonth = new Date().toISOString().slice(0, 7);
  const [from, setFrom] = useState(thisMonth);
  const [months, setMonths] = useState(1);
  const act = useMutation({
    mutationFn: () =>
      open === 'reactivate'
        ? api<void>(`/payments/person/${member.id}/reactivate`, {
            method: 'POST',
            body: { reason },
          })
        : api<void>(`/payments/person/${member.id}/pause`, {
            method: 'POST',
            body: { from, months, reason },
          }),
    onSuccess: async () => {
      setOpen(null);
      setReason('');
      await refresh();
    },
  });
  return (
    <Card>
      <h2 className="font-medium">{t('payments.actions')}</h2>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-pressed={open === 'reactivate'}
          className="btn-secondary text-sm"
          onClick={() => setOpen(open === 'reactivate' ? null : 'reactivate')}
        >
          {t('payments.reactivate')}
        </button>
        <button
          type="button"
          aria-pressed={open === 'pause'}
          className="btn-secondary text-sm"
          onClick={() => setOpen(open === 'pause' ? null : 'pause')}
        >
          {t('payments.pause')}
        </button>
      </div>
      {open && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            act.mutate();
          }}
        >
          <p className="text-sm text-slate-600">
            {open === 'reactivate' ? t('payments.reactivateHelp') : t('payments.pauseHelp')}
          </p>
          {open === 'pause' && (
            <div className="grid grid-cols-2 gap-2">
              <Field id="pa-from" label={t('payments.pauseFrom')}>
                <input
                  id="pa-from"
                  className="field"
                  type="month"
                  min={thisMonth}
                  required
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </Field>
              <Field id="pa-months" label={t('payments.pauseMonths')}>
                <select
                  id="pa-months"
                  className="field"
                  value={months}
                  onChange={(e) => setMonths(Number(e.target.value))}
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}
          <Field id="pa-reason" label={t('payments.reactivateReason')}>
            <input
              id="pa-reason"
              className="field"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <button className="btn-primary" disabled={act.isPending}>
            {t('actions.confirm')}
          </button>
          <ErrorMessage error={act.error} />
        </form>
      )}
    </Card>
  );
}
