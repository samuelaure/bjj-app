import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  EMAIL_TYPES,
  type EmailLogRow,
  type NotificationSettings,
  type NotificationsView,
} from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { EmptyState, Loading, Modal } from '../../components/ui';
import { api } from '../../lib/api';

const KEY = ['settings', 'notifications'] as const;

/** Settings → Notifications: per-type switches, options, and the log of what was (or would be) sent. */
export function NotificationsTab() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: KEY,
    queryFn: () => api<NotificationsView>('/settings/notifications'),
  });
  const [draft, setDraft] = useState<NotificationSettings | null>(null);
  const [open, setOpen] = useState<EmailLogRow | null>(null);
  const save = useMutation({
    mutationFn: (body: NotificationSettings) =>
      api<void>('/settings/notifications', { method: 'PUT', body }),
    onSuccess: async () => {
      setDraft(null);
      await qc.invalidateQueries({ queryKey: KEY });
    },
  });
  const run = useMutation({
    mutationFn: () => api<{ sent: number }>('/settings/notifications/run', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
  if (q.isPending) return <Loading />;
  if (!q.data) return <ErrorMessage error={q.error} />;
  const v = q.data;
  const d = draft ?? v.settings;
  const tone = {
    resend: 'bg-emerald-50 text-emerald-900',
    log: 'bg-sky-50 text-sky-900',
    off: 'bg-amber-50 text-amber-900',
  }[v.mode];
  return (
    <div className="flex flex-col gap-4">
      <p className={`rounded-lg p-3 text-sm ${tone}`}>{t(`notify.mode.${v.mode}`)}</p>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(d);
        }}
      >
        <h2 className="font-medium">{t('notify.types')}</h2>
        <ul className="flex flex-col divide-y divide-slate-100">
          {EMAIL_TYPES.map((type) => (
            <li key={type} className="flex items-start gap-3 py-2">
              <input
                id={`n-${type}`}
                type="checkbox"
                className="mt-1 size-5 shrink-0"
                checked={d[type]}
                onChange={(e) => setDraft({ ...d, [type]: e.target.checked })}
              />
              <label htmlFor={`n-${type}`} className="flex flex-col">
                <span className="font-medium">{t(`notify.type.${type}`)}</span>
                <span className="text-sm text-slate-500">{t(`notify.help.${type}`)}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="label" htmlFor="n-before">
              {t('notify.reminderDaysBefore')}
            </label>
            <input
              id="n-before"
              className="field"
              type="number"
              min={1}
              max={14}
              value={d.reminderDaysBefore}
              onChange={(e) => setDraft({ ...d, reminderDaysBefore: Number(e.target.value) })}
            />
          </div>
          <div>
            <label className="label" htmlFor="n-miss">
              {t('notify.weMissYouDays')}
            </label>
            <input
              id="n-miss"
              className="field"
              type="number"
              min={7}
              max={90}
              value={d.weMissYouDays}
              onChange={(e) => setDraft({ ...d, weMissYouDays: Number(e.target.value) })}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={!draft || save.isPending}>
            {t('actions.save')}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={run.isPending}
            onClick={() => run.mutate()}
          >
            {t('notify.runNow')}
          </button>
        </div>
        {run.data && (
          <p className="text-sm text-slate-600">{t('notify.ran', { count: run.data.sent })}</p>
        )}
        <ErrorMessage error={save.error ?? run.error} />
      </form>

      <div className="card">
        <h2 className="font-medium">{t('notify.log')}</h2>
        {v.recent.length === 0 ? (
          <EmptyState title={t('notify.logEmpty')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-3 font-medium">{t('notify.when')}</th>
                  <th className="py-2 pr-3 font-medium">{t('notify.what')}</th>
                  <th className="py-2 pr-3 font-medium">{t('notify.to')}</th>
                  <th className="py-2 font-medium">{t('notify.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {v.recent.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 pr-3 whitespace-nowrap text-slate-500">
                      {new Date(r.createdAt).toLocaleString('es-ES', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="py-2 pr-3">
                      {r.body ? (
                        <button
                          type="button"
                          className="text-left underline"
                          onClick={() => setOpen(r)}
                        >
                          {r.subject}
                        </button>
                      ) : (
                        r.subject
                      )}
                    </td>
                    <td className="py-2 pr-3 break-all">{r.to}</td>
                    <td className="py-2">{t(`notify.st.${r.status}`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Modal open={open !== null} title={open?.subject ?? ''} onClose={() => setOpen(null)}>
        <p className="text-sm whitespace-pre-wrap">{open?.body}</p>
      </Modal>
    </div>
  );
}
