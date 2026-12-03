import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  beltsFor,
  MAX_STRIPES,
  type Belt,
  type GuardianInput,
  type Member,
  type MemberInput,
  type MemberKind,
  type Plan,
} from '@bjj/shared';
import { BeltBadge } from '../../components/BeltBadge';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Modal } from '../../components/ui';
import { api } from '../../lib/api';
import { formatCents } from '../../lib/format';

export const MEMBERS_KEY = ['members'] as const;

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

const emptyGuardian: GuardianDraft = { firstName: '', lastName: '', phone: '', email: '' };
/** New members fall due on the day they join (capped at 28, which every month has). */
const todayDay = () => Math.min(28, new Date().getDate());

function draftFrom(m: Member | undefined, kind: MemberKind | undefined): Draft {
  const base: Draft = m
    ? {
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
      }
    : {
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
  if (kind && kind !== base.kind) {
    return {
      ...base,
      kind,
      belt: beltsFor(kind).includes(base.belt) ? base.belt : 'white',
    };
  }
  return base;
}

/**
 * Create or edit a member in an overlay; the page behind does not change while editing.
 * The member type (adult/kid) is chosen when creating; on an existing member it only changes
 * through the explicit "Change member type" action, which opens this editor with `kind` set
 * (it changes the belt progression, the guardian and who accepts the conditions).
 */
export function MemberEditor(props: {
  open: boolean;
  member?: Member;
  /** Change-type mode: the target kind. */
  kind?: MemberKind;
  onClose: () => void;
  onSaved?: (m: Member) => void;
}) {
  const { t } = useTranslation();
  const title = props.kind
    ? t('members.changeType')
    : props.member
      ? t('members.editTitle')
      : t('members.new');
  return (
    <Modal open={props.open} title={title} onClose={props.onClose} wide>
      {props.open && (
        <EditorBody
          key={`${props.member?.id ?? 'new'}|${props.kind ?? ''}`}
          member={props.member}
          kind={props.kind}
          onClose={props.onClose}
          onSaved={props.onSaved}
        />
      )}
    </Modal>
  );
}

function EditorBody(props: {
  member?: Member;
  kind?: MemberKind;
  onClose: () => void;
  onSaved?: (m: Member) => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api<Plan[]>('/plans') });
  const [d, setD] = useState<Draft>(() => draftFrom(props.member, props.kind));
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setD((cur) => ({ ...cur, [key]: value }));
  const setG = (key: keyof GuardianDraft, value: string) =>
    setD((cur) => ({ ...cur, guardian: { ...cur.guardian, [key]: value } }));
  const creating = !props.member;

  const save = useMutation({
    mutationFn: (body: MemberInput) =>
      props.member
        ? api<Member>(`/members/${props.member.id}`, { method: 'PUT', body })
        : api<Member>('/members', { method: 'POST', body }),
    onSuccess: async (m) => {
      await qc.invalidateQueries({ queryKey: MEMBERS_KEY });
      await qc.invalidateQueries({ queryKey: ['payments'] });
      props.onSaved?.(m);
      props.onClose();
    },
  });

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
    <form onSubmit={submit} className="flex flex-col gap-4">
      {props.kind && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {props.kind === 'kid' ? t('members.toKidWarn') : t('members.toAdultWarn')}
        </p>
      )}
      {creating && (
        <fieldset>
          <legend className="label">{t('members.kind')}</legend>
          <div className="grid grid-cols-2 gap-2">
            {(['adult', 'kid'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={d.kind === k}
                onClick={() =>
                  setD((cur) => ({
                    ...cur,
                    kind: k,
                    belt: beltsFor(k).includes(cur.belt) ? cur.belt : 'white',
                  }))
                }
                className={`btn ${d.kind === k ? 'bg-slate-900 text-white' : 'border border-slate-300 bg-white'}`}
              >
                {k === 'adult' ? t('members.kindAdult') : t('members.kindKid')}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="grid gap-3 md:grid-cols-2">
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
      </div>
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
      <div className="grid gap-3 md:grid-cols-2">
        <Field id="m-plan" label={t('members.plan')}>
          <select
            id="m-plan"
            className="field"
            value={d.planId}
            onChange={(e) => set('planId', e.target.value)}
          >
            <option value="">{t('members.noPlan')}</option>
            {plans.data?.map((p) => (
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
          </Field>
        )}
      </div>

      {d.kind === 'kid' && (
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 p-3">
          <div>
            <h3 className="font-medium">{t('members.guardian')}</h3>
            <p className="text-sm text-slate-500">{t('members.guardianHelp')}</p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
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
          </div>
        </div>
      )}

      <ErrorMessage error={save.error ?? plans.error} />
      <div className="sticky bottom-0 grid grid-cols-2 gap-2 bg-white pt-2">
        <button type="button" className="btn-secondary" onClick={props.onClose}>
          {t('actions.cancel')}
        </button>
        <button className="btn-primary" disabled={save.isPending}>
          {t('actions.save')}
        </button>
      </div>
    </form>
  );
}

export function Field(props: {
  id: string;
  label: string;
  optional?: boolean;
  children: ReactNode;
}) {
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
