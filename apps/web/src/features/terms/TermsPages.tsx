import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AcceptTerms, PendingTerms, Plan, TermsDoc, TermsInput } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Modal, useConfirm } from '../../components/ui';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { TERMS_DRAFT, TERMS_TITLE } from './template';

const KEY = ['terms'] as const;

/** Settings: versions of the general conditions and of each plan's conditions. */
export function TermsEditor() {
  const { t } = useTranslation();
  const docs = useQuery({ queryKey: KEY, queryFn: () => api<TermsDoc[]>('/terms') });
  const plans = useQuery({
    queryKey: ['plans', 'all'],
    queryFn: () => api<Plan[]>('/plans?all=1'),
  });
  const [writing, setWriting] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const scopes: Array<{ key: string; planId: string | null; label: string }> = [
    { key: 'general', planId: null, label: t('terms.general') },
    ...(plans.data ?? []).map((p) => ({ key: p.id, planId: p.id, label: p.name })),
  ];
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="font-medium">{t('terms.title')}</h2>
      <p className="text-sm text-slate-500">{t('terms.help')}</p>
      {scopes.map((s) => {
        const versions = (docs.data ?? []).filter((d) => d.planId === s.planId);
        const last = versions[0];
        return (
          <div key={s.key} className="flex flex-col gap-2 border-t border-slate-100 pt-2">
            <h3 className="text-sm font-medium">{s.label}</h3>
            {versions.map((d) => (
              <div key={d.id} className="flex flex-col gap-1">
                <button
                  type="button"
                  className="flex items-center gap-2 text-left text-sm"
                  onClick={() => setOpen(open === d.id ? null : d.id)}
                >
                  <span className="flex-1">{t('terms.version', { n: d.version })}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${d.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}
                  >
                    {d.status === 'approved'
                      ? t('terms.approvedOn', { date: formatDate(d.approvedAt!.slice(0, 10)) })
                      : t('terms.pendingReview')}
                  </span>
                </button>
              </div>
            ))}
            {writing === s.key ? (
              <NewVersion planId={s.planId} from={last ?? null} onDone={() => setWriting(null)} />
            ) : (
              <button
                type="button"
                className="btn-secondary self-start text-sm"
                onClick={() => setWriting(s.key)}
              >
                {t('terms.newVersion')}
              </button>
            )}
          </div>
        );
      })}
      <ErrorMessage error={docs.error ?? plans.error} />
      <Modal
        open={open !== null}
        title={(() => {
          const d = docs.data?.find((x) => x.id === open);
          return d ? `${d.title} · ${t('terms.version', { n: d.version })}` : '';
        })()}
        onClose={() => setOpen(null)}
        wide
      >
        {docs.data?.find((x) => x.id === open) && (
          <DocView doc={docs.data.find((x) => x.id === open)!} />
        )}
      </Modal>
    </div>
  );
}

function DocView({ doc }: { doc: TermsDoc }) {
  const { t } = useTranslation();
  const { ask, dialog } = useConfirm();
  const qc = useQueryClient();
  const approve = useMutation({
    mutationFn: () =>
      api<void>(`/terms/${doc.id}/approve`, { method: 'POST', body: { confirm: true } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
  return (
    <div className="flex flex-col gap-3">
      <p className="font-medium">{doc.title}</p>
      <p className="max-h-64 overflow-y-auto text-sm whitespace-pre-wrap">{doc.body}</p>
      {doc.status === 'approved' ? (
        <p className="text-sm text-slate-500">
          {t('terms.acceptances', { count: doc.acceptances })}
        </p>
      ) : (
        <button
          type="button"
          className="btn-primary"
          disabled={approve.isPending}
          onClick={async () => {
            if (
              await ask({
                title: t('terms.approve'),
                body: t('terms.approveConfirm'),
                confirm: t('terms.approve'),
                danger: false,
              })
            )
              approve.mutate();
          }}
        >
          {t('terms.approve')}
        </button>
      )}
      <ErrorMessage error={approve.error} />
      {dialog}
    </div>
  );
}

function NewVersion(props: { planId: string | null; from: TermsDoc | null; onDone: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [title, setTitle] = useState(
    props.from?.title ?? (props.planId ? t('terms.planTitle') : TERMS_TITLE),
  );
  const [body, setBody] = useState(props.from?.body ?? (props.planId ? '' : TERMS_DRAFT));
  const save = useMutation({
    mutationFn: (input: TermsInput) => api<void>('/terms', { method: 'POST', body: input }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: KEY });
      props.onDone();
    },
  });
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ planId: props.planId, title, body });
      }}
    >
      <p className="text-sm text-slate-600">{t('terms.newHelp')}</p>
      <label className="label" htmlFor="tv-title">
        {t('terms.docTitle')}
      </label>
      <input
        id="tv-title"
        className="field"
        required
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <label className="label" htmlFor="tv-body">
        {t('terms.body')}
      </label>
      <textarea
        id="tv-body"
        className="field min-h-64 font-mono text-xs"
        required
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-secondary" onClick={props.onDone}>
          {t('actions.cancel')}
        </button>
        <button className="btn-primary" disabled={save.isPending}>
          {t('terms.saveDraft')}
        </button>
      </div>
      <ErrorMessage error={save.error} />
    </form>
  );
}

/**
 * Portal: everything the account still has to accept, one text at a time, before the rest of the
 * portal. A guardian accepts once per minor. Nothing appears while texts are drafts.
 */
export function TermsGate({ pending }: { pending: PendingTerms[] }) {
  const { t } = useTranslation();
  const { ask, dialog } = useConfirm();
  const qc = useQueryClient();
  const current = pending[0]!;
  const [checked, setChecked] = useState(false);
  const accept = useMutation({
    mutationFn: (body: AcceptTerms) => api<void>('/portal/terms/accept', { method: 'POST', body }),
    onSuccess: async () => {
      setChecked(false);
      await qc.invalidateQueries({ queryKey: ['portal'] });
    },
  });
  return (
    <section className="flex flex-col gap-3 pb-8">
      <h1 className="text-2xl font-semibold">{current.title}</h1>
      <p className="text-sm text-slate-600">
        {current.forMinor ? t('terms.forMinor', { name: current.personName }) : t('terms.forYou')}
        {' · '}
        {t('terms.version', { n: current.version })}
        {pending.length > 1 && ` · ${t('terms.remaining', { count: pending.length })}`}
      </p>
      <div className="max-h-[55dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 text-sm whitespace-pre-wrap">
        {current.body}
      </div>
      <label className="flex min-h-11 items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 size-5 shrink-0"
          checked={checked}
          onChange={(e) => setChecked(e.target.checked)}
        />
        <span className="text-sm">
          {current.forMinor
            ? t('terms.checkboxMinor', { name: current.personName })
            : t('terms.checkbox')}
        </span>
      </label>
      <button
        type="button"
        className="btn-primary"
        disabled={!checked || accept.isPending}
        onClick={async () => {
          if (
            await ask({
              title: t('terms.accept'),
              body: t('terms.confirm'),
              confirm: t('terms.accept'),
              danger: false,
            })
          ) {
            accept.mutate({
              documentId: current.documentId,
              personId: current.personId,
              accepted: true,
            });
          }
        }}
      >
        {t('terms.accept')}
      </button>
      <ErrorMessage error={accept.error} />
      {dialog}
    </section>
  );
}
