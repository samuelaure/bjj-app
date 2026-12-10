import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import type {
  DeskEntry,
  Member,
  MemberEvent,
  MemberInput,
  PasswordLinkResponse,
  PaymentRow,
  Plan,
} from '@bjj/shared';
import { BeltBadge, beltColor } from '../../components/BeltBadge';
import { IconBack, IconChat, IconMail, IconPhone } from '../../components/icons';
import { PayStatusPill } from '../../components/PayStatus';
import { ErrorMessage } from '../../components/ErrorMessage';
import { ExtrasLine } from '../../components/ExtrasLine';
import { QrCode } from '../../components/QrCode';
import { Avatar, Loading, Modal, StatusPill, useConfirm, type Tone } from '../../components/ui';
import { api } from '../../lib/api';
import { formatCents, formatDate, formatMonth } from '../../lib/format';
import { useSession } from '../auth/session';
import { ChargeForm, useRefreshPayments, VoidForm } from '../payments/PaymentsPage';
import { Field, MEMBERS_KEY, MemberEditor } from './MemberEditor';

type Dialog = 'edit' | 'type' | 'charge' | 'pause' | 'reactivate' | 'plan' | null;

/**
 * A member's page: read-only facts, the actions that make sense for the membership's current
 * state (a state machine — not fixed buttons), and the history. Every change happens in an
 * overlay; the page behind stays as it is.
 */
export function MemberPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const me = useSession();
  const desk = me.gym?.roles.some((r) => r === 'admin' || r === 'reception') ?? false;
  const member = useQuery({
    queryKey: [...MEMBERS_KEY, id],
    queryFn: () => api<Member>(`/members/${id}`),
  });
  const navigate = useNavigate();
  if (member.isPending) return <Loading rows={5} />;
  if (!member.data)
    return <ErrorMessage error={member.error} onRetry={() => void member.refetch()} />;
  const m = member.data;
  return (
    <section className="flex flex-col gap-4 pb-8">
      <button
        type="button"
        className="btn-ghost -ml-2 self-start px-2"
        onClick={() => void navigate('/members')}
      >
        <IconBack className="size-5" />
        {t('members.title')}
      </button>
      <Header member={m} desk={desk} />
      <div className="grid gap-4 md:grid-cols-2">
        <InfoCard member={m} desk={desk} />
        {desk && <BillingCard member={m} />}
      </div>
      {desk && <PaymentsHistory member={m} />}
      {desk && <Timeline id={m.id} />}
      {desk && (
        <div className="grid gap-4 md:grid-cols-2">
          <PortalCard member={m} />
          <QrCard member={m} />
        </div>
      )}
    </section>
  );
}

const STATE_TONE: Record<Member['membershipState'], Tone> = {
  active: 'ok',
  paused: 'info',
  overdue: 'danger',
  inactive: 'neutral',
  left: 'neutral',
  no_plan: 'neutral',
};

/** Spanish mobile numbers are stored without the country code; WhatsApp needs it. */
const waNumber = (phone: string) => {
  const digits = phone.replace(/\D/g, '');
  return digits.length === 9 ? `34${digits}` : digits.replace(/^00/, '');
};

function Header({ member: m, desk }: { member: Member; desk: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const refresh = useRefreshPayments();
  const { ask, dialog: confirmDialog } = useConfirm();
  const [dialog, setDialog] = useState<Dialog>(null);
  const done = async () => {
    setDialog(null);
    await refresh();
    await qc.invalidateQueries({ queryKey: [...MEMBERS_KEY, m.id] });
  };
  const archive = useMutation({
    mutationFn: (restore: boolean) =>
      api<Member>(`/members/${m.id}/${restore ? 'restore' : 'archive'}`, { method: 'POST' }),
    onSuccess: done,
  });
  const resume = useMutation({
    mutationFn: () => api<void>(`/payments/person/${m.id}/resume`, { method: 'POST' }),
    onSuccess: done,
  });
  const leave = async () => {
    if (
      await ask({
        title: t('members.leaveTitle'),
        body: t('members.archiveConfirm'),
        confirm: t('members.leave'),
      })
    )
      archive.mutate(false);
  };

  // What each state allows (decided with the gym 2026-12-02).
  const actions: Array<{
    label: string;
    onClick: () => void;
    primary?: boolean;
    danger?: boolean;
  }> = [];
  const s = m.membershipState;
  if (s === 'active') {
    actions.push({ label: t('members.actPause'), onClick: () => setDialog('pause') });
    actions.push({ label: t('members.actChangePlan'), onClick: () => setDialog('plan') });
    actions.push({ label: t('members.leave'), danger: true, onClick: () => void leave() });
  } else if (s === 'paused') {
    actions.push({
      label: t('members.actResume'),
      primary: true,
      onClick: async () => {
        if (
          await ask({
            title: t('members.actResume'),
            body: t('members.resumeConfirm'),
            confirm: t('members.actResume'),
            danger: false,
          })
        )
          resume.mutate();
      },
    });
  } else if (s === 'overdue') {
    actions.push({
      label: t('members.actCharge'),
      primary: true,
      onClick: () => setDialog('charge'),
    });
    actions.push({ label: t('payments.reactivate'), onClick: () => setDialog('reactivate') });
    actions.push({ label: t('members.leave'), danger: true, onClick: () => void leave() });
  } else if (s === 'inactive') {
    actions.push({
      label: t('payments.reactivate'),
      primary: true,
      onClick: () => setDialog('reactivate'),
    });
    actions.push({ label: t('members.leave'), danger: true, onClick: () => void leave() });
  } else if (s === 'left') {
    actions.push(
      m.planId
        ? { label: t('payments.reactivate'), primary: true, onClick: () => setDialog('reactivate') }
        : { label: t('members.restore'), primary: true, onClick: () => archive.mutate(true) },
    );
  } else {
    actions.push({
      label: t('members.actAssignPlan'),
      primary: true,
      onClick: () => setDialog('plan'),
    });
    actions.push({ label: t('members.leave'), danger: true, onClick: () => void leave() });
  }

  const phone = m.phone ?? m.guardian?.phone ?? null;
  const email = m.email ?? m.guardian?.email ?? null;
  const primary = actions.filter((a) => a.primary);
  const secondary = actions.filter((a) => !a.primary);
  return (
    <div className="card gap-5 p-5">
      <div className="flex items-start gap-4">
        <Avatar first={m.firstName} last={m.lastName} ring={beltColor(m.belt)} size="lg" />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <h1 className="display text-3xl md:text-4xl">
            {m.firstName} {m.lastName}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={STATE_TONE[m.membershipState]} size="md">
              {t(`membershipState.${m.membershipState}`)}
            </StatusPill>
            {m.paymentStatus !== 'paid' && m.paymentStatus !== m.membershipState && (
              <PayStatusPill status={m.paymentStatus} size="md" />
            )}
            {m.isDemo && <StatusPill tone="neutral">{t('members.demoBadge')}</StatusPill>}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-sunken px-3 py-3">
        <BeltBadge belt={m.belt} stripes={m.stripes} size="lg" />
        <span className="font-semibold">
          {t('beltLabel', { belt: t(`belts.${m.belt}`).toLowerCase(), count: m.stripes })}
        </span>
        <span className="text-sm text-ink-3">
          {m.kind === 'kid' ? t('members.kindKid') : t('members.kindAdult')}
        </span>
      </div>
      {m.pause && (
        <p className="text-sm font-medium text-info">
          {t('members.pausedRange', {
            from: formatMonth(m.pause.from),
            until: formatMonth(m.pause.until),
          })}
        </p>
      )}
      {(phone || email) && (
        <div className="grid grid-cols-3 gap-2">
          {phone && (
            <a href={`tel:${phone}`} className="btn-secondary flex-col gap-0.5 py-2 text-xs">
              <IconPhone className="size-5" />
              {t('ux.call')}
            </a>
          )}
          {phone && (
            <a
              href={`https://wa.me/${waNumber(phone)}`}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary flex-col gap-0.5 py-2 text-xs"
            >
              <IconChat className="size-5" />
              {t('ux.whatsapp')}
            </a>
          )}
          {email && (
            <a href={`mailto:${email}`} className="btn-secondary flex-col gap-0.5 py-2 text-xs">
              <IconMail className="size-5" />
              {t('ux.email')}
            </a>
          )}
        </div>
      )}
      {desk && actions.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          {primary.map((a) => (
            <button key={a.label} type="button" className="btn-primary" onClick={a.onClick}>
              {a.label}
            </button>
          ))}
          {secondary.map((a) => (
            <button
              key={a.label}
              type="button"
              className={a.danger ? 'btn-ghost text-danger md:ml-auto' : 'btn-secondary'}
              onClick={a.onClick}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
      <ErrorMessage error={archive.error ?? resume.error} />
      {confirmDialog}
      <ChargeModal
        member={m}
        open={dialog === 'charge'}
        onClose={() => setDialog(null)}
        onDone={done}
      />
      <PauseModal
        member={m}
        open={dialog === 'pause'}
        onClose={() => setDialog(null)}
        onDone={done}
      />
      <ReactivateModal
        member={m}
        open={dialog === 'reactivate'}
        onClose={() => setDialog(null)}
        onDone={done}
      />
      <PlanModal
        member={m}
        open={dialog === 'plan'}
        onClose={() => setDialog(null)}
        onDone={done}
      />
    </div>
  );
}

function InfoCard({ member: m, desk }: { member: Member; desk: boolean }) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<'edit' | 'type' | null>(null);
  const { ask, dialog: confirmDialog } = useConfirm();
  const rows: Array<[string, ReactNode]> = [
    [t('members.phone'), m.phone ?? '—'],
    [t('members.email'), m.email ?? '—'],
    [t('members.birthDate'), m.birthDate ? formatDate(m.birthDate) : '—'],
    [t('members.joinedOn'), formatDate(m.joinedOn)],
  ];
  if (m.guardian) {
    rows.push([
      t('members.guardian'),
      [`${m.guardian.firstName} ${m.guardian.lastName}`, m.guardian.phone, m.guardian.email]
        .filter(Boolean)
        .join(' · '),
    ]);
  }
  return (
    <div className="card">
      <div className="flex items-center gap-2">
        <h2 className="eyebrow mr-auto">{t('members.data')}</h2>
        {desk && (
          <button type="button" className="btn-secondary text-sm" onClick={() => setDialog('edit')}>
            {t('actions.edit')}
          </button>
        )}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-3">{k}</dt>
            <dd className="break-words">{v}</dd>
          </div>
        ))}
      </dl>
      {desk && (
        <button
          type="button"
          className="self-start text-sm text-slate-600 underline"
          onClick={async () => {
            if (
              await ask({
                title: t('members.changeType'),
                body: m.kind === 'adult' ? t('members.toKidWarn') : t('members.toAdultWarn'),
                confirm: t('actions.continue'),
                danger: false,
              })
            )
              setDialog('type');
          }}
        >
          {t('members.changeType')}
        </button>
      )}
      {confirmDialog}
      <MemberEditor open={dialog === 'edit'} member={m} onClose={() => setDialog(null)} />
      <MemberEditor
        open={dialog === 'type'}
        member={m}
        kind={m.kind === 'adult' ? 'kid' : 'adult'}
        onClose={() => setDialog(null)}
      />
    </div>
  );
}

function BillingCard({ member: m }: { member: Member }) {
  const { t } = useTranslation();
  return (
    <div className="card">
      <h2 className="eyebrow">{t('members.billing')}</h2>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <PayStatusPill status={m.paymentStatus} size="md" />
        {m.daysLate > 0 && (
          <span className="font-semibold text-danger">
            {t('payments.daysLate', { count: m.daysLate })}
          </span>
        )}
      </div>
      {m.nextDue && (
        <p className="flex items-baseline gap-2">
          <span className="display num text-3xl">{formatDate(m.nextDue)}</span>
          <span className="text-sm text-ink-3">{t('portal.nextDue')}</span>
        </p>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-ink-3">{t('members.plan')}</dt>
        <dd>{m.planName ?? t('members.noPlan')}</dd>
        {m.billingDay && (
          <>
            <dt className="text-ink-3">{t('members.billingDayShort')}</dt>
            <dd>{m.billingDay}</dd>
          </>
        )}
      </dl>
      <ExtrasLine extras={m.extras} commitmentEndsOn={m.commitmentEndsOn} />
    </div>
  );
}

/** A DeskEntry built from the member page, so the charge form is the same everywhere. */
function useEntry(m: Member): DeskEntry | null {
  const plans = useQuery({
    queryKey: ['plans', 'all'],
    queryFn: () => api<Plan[]>('/plans?all=1'),
  });
  if (!plans.data) return null;
  const plan = plans.data.find((p) => p.id === m.planId);
  return {
    personId: m.id,
    firstName: m.firstName,
    lastName: m.lastName,
    kind: m.kind,
    belt: m.belt,
    stripes: m.stripes,
    planName: plan?.name ?? null,
    feeCents: plan?.feeCents ?? null,
    periodMonths: plan?.periodMonths ?? null,
    status: m.paymentStatus,
    nextDue: m.nextDue,
    daysLate: m.daysLate,
    lastPayment: null,
    isDemo: m.isDemo,
  };
}

function ChargeModal(props: {
  member: Member;
  open: boolean;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const entry = useEntry(props.member);
  return (
    <Modal open={props.open} title={t('payments.chargeTitle')} onClose={props.onClose}>
      {entry ? <ChargeForm entry={entry} onDone={props.onDone} /> : <Loading rows={2} />}
    </Modal>
  );
}

function PauseModal(props: {
  member: Member;
  open: boolean;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const thisMonth = new Date().toISOString().slice(0, 7);
  const [from, setFrom] = useState(thisMonth);
  const [months, setMonths] = useState(1);
  const [reason, setReason] = useState('');
  const pause = useMutation({
    mutationFn: () =>
      api<void>(`/payments/person/${props.member.id}/pause`, {
        method: 'POST',
        body: { from, months, reason },
      }),
    onSuccess: props.onDone,
  });
  return (
    <Modal open={props.open} title={t('payments.pause')} onClose={props.onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          pause.mutate();
        }}
      >
        <p className="text-sm text-slate-600">{t('payments.pauseHelp')}</p>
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
        <Field id="pa-reason" label={t('payments.reactivateReason')}>
          <input
            id="pa-reason"
            className="field"
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <ErrorMessage error={pause.error} />
        <ModalButtons
          onCancel={props.onClose}
          pending={pause.isPending}
          label={t('payments.pause')}
        />
      </form>
    </Modal>
  );
}

function ReactivateModal(props: {
  member: Member;
  open: boolean;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const go = useMutation({
    mutationFn: () =>
      api<void>(`/payments/person/${props.member.id}/reactivate`, {
        method: 'POST',
        body: { reason },
      }),
    onSuccess: props.onDone,
  });
  return (
    <Modal open={props.open} title={t('payments.reactivate')} onClose={props.onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          go.mutate();
        }}
      >
        <p className="text-sm text-slate-600">{t('payments.reactivateHelp')}</p>
        <Field id="re-reason" label={t('payments.reactivateReason')}>
          <input
            id="re-reason"
            className="field"
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <ErrorMessage error={go.error} />
        <ModalButtons
          onCancel={props.onClose}
          pending={go.isPending}
          label={t('payments.reactivate')}
        />
      </form>
    </Modal>
  );
}

/** Desk-side plan change: the member's record with another plan (restarts the minimum stay). */
function PlanModal(props: {
  member: Member;
  open: boolean;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const m = props.member;
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api<Plan[]>('/plans') });
  const [planId, setPlanId] = useState(m.planId ?? '');
  const save = useMutation({
    mutationFn: () => {
      const body: MemberInput = {
        kind: m.kind,
        firstName: m.firstName,
        lastName: m.lastName,
        phone: m.phone ?? '',
        email: m.email ?? '',
        birthDate: m.birthDate ?? '',
        belt: m.belt,
        stripes: m.stripes,
        planId: planId || null,
        billingDay: m.billingDay ?? Math.min(28, new Date().getDate()),
        guardian: m.guardian
          ? {
              firstName: m.guardian.firstName,
              lastName: m.guardian.lastName,
              phone: m.guardian.phone ?? '',
              email: m.guardian.email ?? '',
            }
          : null,
      };
      return api<Member>(`/members/${m.id}`, { method: 'PUT', body });
    },
    onSuccess: props.onDone,
  });
  return (
    <Modal
      open={props.open}
      title={m.planId ? t('members.actChangePlan') : t('members.actAssignPlan')}
      onClose={props.onClose}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field id="pl-plan" label={t('members.plan')}>
          <select
            id="pl-plan"
            className="field"
            required
            value={planId}
            onChange={(e) => setPlanId(e.target.value)}
          >
            <option value="" disabled>
              —
            </option>
            {plans.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {`${p.name} · ${formatCents(p.feeCents)} ${t(`planPeriod.${p.periodMonths as 1 | 3 | 6 | 12}`)}`}
              </option>
            ))}
          </select>
        </Field>
        {m.commitmentEndsOn && (
          <p className="text-sm text-amber-700">
            {t('planChange.commitmentWarn', { date: formatDate(m.commitmentEndsOn) })}
          </p>
        )}
        <ErrorMessage error={save.error ?? plans.error} />
        <ModalButtons onCancel={props.onClose} pending={save.isPending} label={t('actions.save')} />
      </form>
    </Modal>
  );
}

function ModalButtons(props: { onCancel: () => void; pending: boolean; label: string }) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-2 gap-2">
      <button type="button" className="btn-secondary" onClick={props.onCancel}>
        {t('actions.cancel')}
      </button>
      <button className="btn-primary" disabled={props.pending}>
        {props.label}
      </button>
    </div>
  );
}

function PaymentsHistory({ member }: { member: Member }) {
  const { t } = useTranslation();
  const refresh = useRefreshPayments();
  const history = useQuery({
    queryKey: ['payments', 'person', member.id],
    queryFn: () => api<PaymentRow[]>(`/payments/person/${member.id}`),
  });
  const [voiding, setVoiding] = useState<PaymentRow | null>(null);
  return (
    <div className="card">
      <h2 className="eyebrow">{t('payments.history')}</h2>
      {history.isPending && <Loading rows={2} />}
      {history.data?.length === 0 && (
        <p className="text-sm text-slate-500">{t('payments.noHistory')}</p>
      )}
      <ul className="divide-y divide-slate-100">
        {history.data?.map((p) => (
          <li key={p.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm">
            <span
              className={`min-w-40 flex-1 font-medium ${p.voided ? 'text-slate-400 line-through' : ''} ${p.kind !== 'payment' ? 'italic' : ''}`}
            >
              {p.kind === 'payment' && p.concept !== 'membership'
                ? t(`paymentConcept.${p.concept}`)
                : t('payments.periodLabel', {
                    count: p.monthsCovered,
                    from: formatMonth(p.month),
                    extra: p.monthsCovered - 1,
                  })}
            </span>
            <span className="text-slate-500">
              {p.kind === 'waiver'
                ? t('payments.waived', { reason: p.reason })
                : p.kind === 'pause'
                  ? t('payments.paused', { reason: p.reason })
                  : t('payments.paidOn', { date: formatDate(p.paidOn) })}
              {p.methodName && ` · ${p.methodName}`}
              {p.voided && ` · ${t('payments.voided', { reason: p.voidReason })}`}
            </span>
            <span className="tabular-nums">{formatCents(p.amountCents)}</span>
            {!p.voided && (
              <button
                type="button"
                className="text-slate-600 underline"
                onClick={() => setVoiding(p)}
              >
                {t('payments.void')}
              </button>
            )}
          </li>
        ))}
      </ul>
      <ErrorMessage error={history.error} />
      <Modal
        open={voiding !== null}
        title={t('payments.voidConfirm')}
        onClose={() => setVoiding(null)}
      >
        {voiding && (
          <VoidForm
            payment={voiding}
            path={
              voiding.kind === 'payment'
                ? `/payments/${voiding.id}/void`
                : `/payments/adjustments/${voiding.id}/void`
            }
            onDone={async () => {
              setVoiding(null);
              await refresh();
            }}
          />
        )}
      </Modal>
    </div>
  );
}

function Timeline({ id }: { id: string }) {
  const { t } = useTranslation();
  const history = useQuery({
    queryKey: [...MEMBERS_KEY, id, 'history'],
    queryFn: () => api<MemberEvent[]>(`/members/${id}/history`),
  });
  return (
    <div className="card">
      <h2 className="eyebrow">{t('members.timeline')}</h2>
      {history.isPending && <Loading rows={2} />}
      {history.data?.length === 0 && (
        <p className="text-sm text-slate-500">{t('members.timelineEmpty')}</p>
      )}
      <ol className="flex flex-col gap-2 border-l border-slate-200 pl-4">
        {history.data?.map((e, i) => (
          <li key={i} className="text-sm">
            <span className="font-medium">
              {t(`memberEvent.${e.action}`, { defaultValue: e.action })}
            </span>
            {e.detail && <span className="text-slate-600">{` · ${e.detail}`}</span>}
            <span className="block text-xs text-slate-500">
              {new Date(e.at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}
              {e.actorName && ` · ${e.actorName}`}
            </span>
          </li>
        ))}
      </ol>
      <ErrorMessage error={history.error} />
    </div>
  );
}

function PortalCard({ member }: { member: Member }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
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
  return (
    <div className="card">
      <h2 className="eyebrow">{t('members.portal')}</h2>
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
    </div>
  );
}

function QrCard({ member }: { member: Member }) {
  const { t } = useTranslation();
  const [printing, setPrinting] = useState(false);
  return (
    <div className="card items-center">
      <h2 className="eyebrow self-start">{t('members.qr')}</h2>
      <QrCode value={member.checkinToken} />
      <p className="text-sm font-medium">
        {member.firstName} {member.lastName}
      </p>
      <button type="button" className="btn-secondary" onClick={() => setPrinting(true)}>
        {t('members.printQr')}
      </button>
      {/* Print just the card: a full-screen overlay is what the browser prints. */}
      <Modal open={printing} title={t('members.qr')} onClose={() => setPrinting(false)}>
        <div className="flex flex-col items-center gap-3">
          <QrCode value={member.checkinToken} size={300} />
          <p className="text-lg font-semibold">
            {member.firstName} {member.lastName}
          </p>
          <button type="button" className="btn-primary print:hidden" onClick={() => window.print()}>
            {t('members.printQr')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
