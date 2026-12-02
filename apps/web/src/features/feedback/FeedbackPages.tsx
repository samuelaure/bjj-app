import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeedbackInput, FeedbackItem, FeedbackRecipient } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';

/** Portal: write to the gym or to one instructor, identified or anonymous. */
export function FeedbackForm() {
  const { t } = useTranslation();
  const recipients = useQuery({
    queryKey: ['portal', 'feedback-recipients'],
    queryFn: () => api<FeedbackRecipient[]>('/portal/feedback/recipients'),
  });
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('gym');
  const [body, setBody] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const send = useMutation({
    mutationFn: (input: FeedbackInput) =>
      api<void>('/portal/feedback', { method: 'POST', body: input }),
    onSuccess: () => {
      setBody('');
      setOpen(false);
    },
  });
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="font-semibold">{t('feedback.title')}</h2>
      {send.isSuccess && !open && <p className="text-sm text-emerald-700">{t('feedback.sent')}</p>}
      {open ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate({ to, body, anonymous });
          }}
        >
          <label className="label" htmlFor="fb-to">
            {t('feedback.to')}
          </label>
          <select id="fb-to" className="field" value={to} onChange={(e) => setTo(e.target.value)}>
            {recipients.data?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id === 'gym' ? t('feedback.toGym') : r.name}
              </option>
            ))}
          </select>
          <label className="label" htmlFor="fb-body">
            {t('feedback.body')}
          </label>
          <textarea
            id="fb-body"
            className="field min-h-28"
            required
            maxLength={2000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <label className="flex min-h-11 items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 size-5 shrink-0"
              checked={anonymous}
              onChange={(e) => setAnonymous(e.target.checked)}
            />
            <span className="text-sm">{t('feedback.anonymous')}</span>
          </label>
          {anonymous && <p className="text-sm text-slate-500">{t('feedback.anonymousHelp')}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
              {t('actions.cancel')}
            </button>
            <button className="btn-primary" disabled={send.isPending}>
              {t('feedback.send')}
            </button>
          </div>
          <ErrorMessage error={send.error ?? recipients.error} />
        </form>
      ) : (
        <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
          {t('feedback.write')}
        </button>
      )}
    </div>
  );
}

/** Admin: the gym's messages; instructors (and admins who teach): those addressed to them. */
export function InboxPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const inbox = useQuery({
    queryKey: ['feedback'],
    queryFn: () => api<FeedbackItem[]>('/feedback'),
  });
  const read = useMutation({
    mutationFn: (id: string) => api<void>(`/feedback/${id}/read`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['feedback'] }),
  });
  return (
    <section className="flex flex-col gap-3 pb-8">
      <h1 className="text-2xl font-semibold">{t('feedback.inbox')}</h1>
      <ErrorMessage error={inbox.error ?? read.error} />
      {inbox.data?.length === 0 && <p className="text-slate-500">{t('feedback.empty')}</p>}
      <ul className="flex flex-col gap-2">
        {inbox.data?.map((f) => (
          <li
            key={f.id}
            className={`flex flex-col gap-1 rounded-xl border p-3 ${f.read ? 'border-slate-200 bg-white' : 'border-sky-300 bg-sky-50'}`}
          >
            <p className="text-xs text-slate-500">
              {formatDate(f.createdOn)}
              {' · '}
              {f.authorName ?? t('feedback.anonymousAuthor')}
              {' · '}
              {f.to === 'gym' ? t('feedback.toGym') : t('feedback.toMe')}
            </p>
            <p className="whitespace-pre-wrap">{f.body}</p>
            {!f.read && (
              <button
                type="button"
                className="self-start text-sm underline"
                onClick={() => read.mutate(f.id)}
              >
                {t('feedback.markRead')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
