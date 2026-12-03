import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { PublicGym, SignupInput, SignupRow } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { QrCode } from '../../components/QrCode';
import { Loading, Modal } from '../../components/ui';
import { api } from '../../lib/api';
import { formatCents, formatDate } from '../../lib/format';
import { MEMBERS_KEY } from '../members/MemberEditor';

type Kid = { firstName: string; lastName: string; birthDate: string };

/**
 * Public sign-up page (/registro/:slug), no login: an adult for themself, or a guardian with one
 * or more kids. It creates a request the desk approves — never a member directly.
 */
export function SignupPage() {
  const { slug } = useParams();
  const { t } = useTranslation();
  const gym = useQuery({
    queryKey: ['public', slug],
    queryFn: () => api<PublicGym>(`/public/gyms/${slug}`),
  });
  const [as, setAs] = useState<'adult' | 'guardian'>('adult');
  const [f, setF] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    birthDate: '',
    message: '',
  });
  const [kids, setKids] = useState<Kid[]>([{ firstName: '', lastName: '', birthDate: '' }]);
  const [planId, setPlanId] = useState('');
  const [wantsTrial, setWantsTrial] = useState(true);
  const [accepted, setAccepted] = useState(false);
  const [website, setWebsite] = useState('');
  const send = useMutation({
    mutationFn: (body: SignupInput) =>
      api<void>(`/public/gyms/${slug}/signup`, { method: 'POST', body }),
  });
  if (gym.isPending)
    return (
      <main className="mx-auto max-w-lg p-4">
        <Loading />
      </main>
    );
  if (!gym.data)
    return (
      <main className="mx-auto max-w-lg p-4">
        <ErrorMessage error={gym.error} />
      </main>
    );
  const g = gym.data;
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send.mutate({
      as,
      ...f,
      kids: as === 'guardian' ? kids : [],
      planId: planId || null,
      wantsTrial,
      termsDocumentId: g.terms?.id ?? null,
      acceptedTerms: accepted,
      website,
    });
  };
  if (send.isSuccess) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-3 p-6 text-center">
        <h1 className="text-2xl font-semibold">{t('signup.thanks')}</h1>
        <p className="text-slate-600">{t('signup.thanksHelp', { gym: g.name })}</p>
      </main>
    );
  }
  const input = (id: string, k: keyof typeof f, label: string, type = 'text', required = true) => (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="field"
        type={type}
        required={required}
        value={f[k]}
        onChange={(e) => set(k, e.target.value)}
      />
    </div>
  );
  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 p-4 pb-12">
      <div>
        <p className="text-sm text-slate-500">{g.name}</p>
        <h1 className="text-2xl font-semibold">{t('signup.title')}</h1>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <fieldset>
          <legend className="label">{t('signup.who')}</legend>
          <div className="grid grid-cols-2 gap-2">
            {(['adult', 'guardian'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={as === k}
                onClick={() => setAs(k)}
                className={`btn ${as === k ? 'bg-slate-900 text-white' : 'border border-slate-300 bg-white'}`}
              >
                {t(`signup.as.${k}`)}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="card">
          <h2 className="font-medium">
            {as === 'adult' ? t('signup.yourData') : t('signup.guardianData')}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {input('s-first', 'firstName', t('members.firstName'))}
            {input('s-last', 'lastName', t('members.lastName'))}
            {input('s-email', 'email', t('members.email'), 'email')}
            {input('s-phone', 'phone', t('members.phone'), 'tel')}
            {as === 'adult' && input('s-birth', 'birthDate', t('members.birthDate'), 'date', false)}
          </div>
        </div>
        {as === 'guardian' &&
          kids.map((k, i) => (
            <div key={i} className="card">
              <h2 className="font-medium">{t('signup.kid', { n: i + 1 })}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {(['firstName', 'lastName', 'birthDate'] as const).map((field) => (
                  <div key={field}>
                    <label className="label" htmlFor={`k${i}-${field}`}>
                      {t(`members.${field}`)}
                    </label>
                    <input
                      id={`k${i}-${field}`}
                      className="field"
                      type={field === 'birthDate' ? 'date' : 'text'}
                      required={field !== 'birthDate'}
                      value={k[field]}
                      onChange={(e) =>
                        setKids(
                          kids.map((x, j) => (j === i ? { ...x, [field]: e.target.value } : x)),
                        )
                      }
                    />
                  </div>
                ))}
              </div>
              {kids.length > 1 && (
                <button
                  type="button"
                  className="self-start text-sm underline"
                  onClick={() => setKids(kids.filter((_, j) => j !== i))}
                >
                  {t('signup.removeKid')}
                </button>
              )}
            </div>
          ))}
        {as === 'guardian' && kids.length < 6 && (
          <button
            type="button"
            className="btn-secondary self-start"
            onClick={() =>
              setKids([...kids, { firstName: '', lastName: f.lastName, birthDate: '' }])
            }
          >
            {t('signup.addKid')}
          </button>
        )}
        <div className="card">
          <label className="label" htmlFor="s-plan">
            {t('signup.plan')}
          </label>
          <select
            id="s-plan"
            className="field"
            value={planId}
            onChange={(e) => setPlanId(e.target.value)}
          >
            <option value="">{t('signup.planUndecided')}</option>
            {g.plans.map((p) => (
              <option key={p.id} value={p.id}>
                {`${p.name} · ${formatCents(p.feeCents)} ${t(`planPeriod.${p.periodMonths as 1 | 3 | 6 | 12}`)}`}
              </option>
            ))}
          </select>
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              className="size-5"
              checked={wantsTrial}
              onChange={(e) => setWantsTrial(e.target.checked)}
            />
            <span>{t('signup.trial')}</span>
          </label>
          <label className="label" htmlFor="s-msg">
            {t('signup.message')}
          </label>
          <textarea
            id="s-msg"
            className="field min-h-20"
            maxLength={500}
            value={f.message}
            onChange={(e) => set('message', e.target.value)}
          />
        </div>
        {/* Honeypot: hidden from people, irresistible to form-filling bots. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label htmlFor="s-website">{t('signup.honeypot')}</label>
          <input
            id="s-website"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </div>
        {g.terms && (
          <div className="card">
            <h2 className="font-medium">{g.terms.title}</h2>
            <div className="max-h-56 overflow-y-auto text-sm whitespace-pre-wrap text-slate-700">
              {g.terms.body}
            </div>
            <label className="flex min-h-11 items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 size-5 shrink-0"
                required
                checked={accepted}
                onChange={(e) => setAccepted(e.target.checked)}
              />
              <span className="text-sm">
                {as === 'guardian' ? t('signup.acceptGuardian') : t('terms.checkbox')}
              </span>
            </label>
          </div>
        )}
        <ErrorMessage error={send.error} />
        <button className="btn-primary" disabled={send.isPending}>
          {t('signup.send')}
        </button>
      </form>
    </main>
  );
}

/** Desk: pending sign-ups, shown above the roster. Hidden when there are none. */
export function SignupRequests() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['signups'], queryFn: () => api<SignupRow[]>('/signups') });
  const [discarding, setDiscarding] = useState<SignupRow | null>(null);
  const [note, setNote] = useState('');
  const done = async () => {
    setDiscarding(null);
    setNote('');
    await qc.invalidateQueries({ queryKey: ['signups'] });
    await qc.invalidateQueries({ queryKey: MEMBERS_KEY });
  };
  const approve = useMutation({
    mutationFn: (id: string) =>
      api<{ members: string[] }>(`/signups/${id}/approve`, { method: 'POST' }),
    onSuccess: done,
  });
  const discard = useMutation({
    mutationFn: () =>
      api<void>(`/signups/${discarding!.id}/discard`, { method: 'POST', body: { note } }),
    onSuccess: done,
  });
  if (!list.data?.length) return <ErrorMessage error={list.error} />;
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-violet-300 bg-violet-50 p-3">
      <h2 className="font-semibold">{t('signup.requests', { count: list.data.length })}</h2>
      <ul className="flex flex-col gap-2">
        {list.data.map((r) => (
          <li key={r.id} className="flex flex-col gap-1 rounded-lg bg-white p-3 text-sm">
            <p className="font-medium">
              {r.name}
              {r.as === 'guardian' && ` · ${t('signup.forKids', { kids: r.kids.join(', ') })}`}
            </p>
            <p className="text-slate-600">
              {[
                r.email,
                r.phone,
                r.planName ?? t('signup.planUndecided'),
                r.wantsTrial ? t('signup.wantsTrial') : null,
                formatDate(r.createdAt.slice(0, 10)),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {r.message && <p className="text-slate-700">{r.message}</p>}
            <div className="mt-1 flex gap-2">
              <button
                type="button"
                className="btn-primary text-sm"
                disabled={approve.isPending}
                onClick={() => approve.mutate(r.id)}
              >
                {t('signup.approve')}
              </button>
              <button
                type="button"
                className="btn-secondary text-sm"
                onClick={() => setDiscarding(r)}
              >
                {t('signup.discard')}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <ErrorMessage error={approve.error} />
      <Modal
        open={discarding !== null}
        title={t('signup.discard')}
        onClose={() => setDiscarding(null)}
      >
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            discard.mutate();
          }}
        >
          <p className="text-sm text-slate-600">{t('signup.discardHelp')}</p>
          <label className="label" htmlFor="sd-note">
            {t('payments.rejectReason')}
          </label>
          <input
            id="sd-note"
            className="field"
            required
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <ErrorMessage error={discard.error} />
          <button className="btn-danger" disabled={discard.isPending}>
            {t('signup.discard')}
          </button>
        </form>
      </Modal>
    </div>
  );
}

/** Settings → Gym: the shareable sign-up link and its QR (for the gym's wall and social media). */
export function SignupLinkCard({ slug }: { slug: string }) {
  const { t } = useTranslation();
  const url = `${window.location.origin}/registro/${slug}`;
  return (
    <div className="card">
      <h2 className="font-medium">{t('signup.linkTitle')}</h2>
      <p className="text-sm text-slate-500">{t('signup.linkHelp')}</p>
      <div className="flex flex-col items-center gap-3 md:flex-row md:items-start">
        <QrCode value={url} size={180} />
        <div className="flex w-full flex-col gap-2">
          <input className="field text-sm" readOnly value={url} />
          <button
            type="button"
            className="btn-secondary self-start"
            onClick={() => void navigator.clipboard?.writeText(url)}
          >
            {t('actions.copy')}
          </button>
        </div>
      </div>
    </div>
  );
}
