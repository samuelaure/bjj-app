import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import type { ClassRoster, ScanResult } from '@bjj/shared';
import { QrScanner } from '../../components/QrScanner';
import { BeltBadge } from '../../components/BeltBadge';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api } from '../../lib/api';
import { formatMinutes, matches } from '../../lib/format';

/**
 * One class on one date. A tap flips the mark on screen immediately and the request follows; if
 * it fails, the mark flips back and the error shows. The mat is a bad place to wait for a
 * spinner per student.
 */
export function RosterPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { scheduleId } = useParams();
  const [params] = useSearchParams();
  const date = params.get('date') ?? '';
  const key = ['classes', scheduleId, date] as const;
  const [query, setQuery] = useState('');

  const roster = useQuery({
    queryKey: key,
    queryFn: () => api<ClassRoster>(`/classes/${scheduleId}/roster?date=${date}`),
  });

  const mark = useMutation({
    mutationFn: (v: { personId: string; present: boolean }) =>
      api<void>(`/classes/${scheduleId}/attendance/${v.personId}`, {
        method: 'PUT',
        body: { date, present: v.present },
      }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<ClassRoster>(key);
      qc.setQueryData<ClassRoster>(key, (cur) => cur && applyMark(cur, v.personId, v.present));
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) qc.setQueryData(key, ctx.previous);
    },
    onSettled: () => {
      // The day view shows the count per class; it is stale after any mark.
      void qc.invalidateQueries({ queryKey: ['classes', 'today'] });
    },
  });

  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  const scan = useMutation({
    mutationFn: (token: string) =>
      api<ScanResult>(`/classes/${scheduleId}/scan`, { method: 'POST', body: { date, token } }),
    onSuccess: (r) => {
      const name = `${r.firstName} ${r.lastName}`;
      setScanMsg(
        r.already ? t('attendance.alreadyScanned', { name }) : t('attendance.scanned', { name }),
      );
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ['classes', 'today'] });
    },
    onError: () => setScanMsg(null),
  });

  const entries = useMemo(
    () => (roster.data?.entries ?? []).filter((e) => matches(query, e.firstName, e.lastName)),
    [roster.data, query],
  );

  const session = roster.data?.session;
  return (
    <section className="flex flex-col gap-3">
      <div className="sticky top-0 z-10 -mx-4 flex flex-col gap-2 bg-slate-50/95 px-4 pt-1 pb-2 backdrop-blur">
        <div className="flex items-center gap-2">
          <button type="button" className="btn-secondary" onClick={() => void navigate('/')}>
            {t('actions.back')}
          </button>
          {session && (
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold">{session.name}</h1>
              <p className="text-sm text-slate-500 tabular-nums">
                {formatMinutes(session.startMinute)}
                {' – '}
                {formatMinutes(session.endMinute)}
                {' · '}
                {t('attendance.present', { count: session.presentCount })}
              </p>
            </div>
          )}
        </div>
        <input
          type="search"
          className="field"
          placeholder={t('attendance.searchPlaceholder')}
          aria-label={t('actions.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="flex items-center gap-2">
        <p className="flex-1 text-sm text-slate-500">{t('attendance.tapHelp')}</p>
        {!scanning && (
          <button type="button" className="btn-primary text-sm" onClick={() => setScanning(true)}>
            {t('attendance.scan')}
          </button>
        )}
      </div>
      {scanning && (
        <QrScanner
          onCode={(text) => scan.mutate(text.trim())}
          onClose={() => {
            setScanning(false);
            setScanMsg(null);
          }}
        />
      )}
      {scanMsg && (
        <p className="rounded-lg bg-emerald-50 p-2 text-sm font-medium text-emerald-800">
          {scanMsg}
        </p>
      )}
      <ErrorMessage error={scan.error} />
      <ErrorMessage error={roster.error ?? mark.error} />
      {roster.data && roster.data.entries.length === 0 && (
        <p className="py-8 text-center text-slate-500">{t('attendance.noMembers')}</p>
      )}

      <ul className="flex flex-col gap-2">
        {entries.map((e) => (
          <li key={e.personId}>
            <button
              type="button"
              aria-pressed={e.present}
              onClick={() => mark.mutate({ personId: e.personId, present: !e.present })}
              className={`flex min-h-16 w-full items-center gap-3 rounded-xl border px-4 text-left transition-colors ${e.present ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 bg-white active:bg-slate-100'}`}
            >
              <span
                aria-hidden="true"
                className={`flex size-8 shrink-0 items-center justify-center rounded-full border-2 ${e.present ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300'}`}
              >
                {e.present && (
                  <svg
                    viewBox="0 0 24 24"
                    className="size-5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                  >
                    <path d="M5 12l5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {e.firstName} {e.lastName}
                </span>
                {(e.source === 'qr' || e.source === 'scan' || (e.intends && !e.present)) && (
                  <span
                    className={`text-xs font-medium ${e.source ? 'text-emerald-700' : 'text-sky-700'}`}
                  >
                    {e.source === 'qr'
                      ? t('attendance.viaQr')
                      : e.source === 'scan'
                        ? t('attendance.viaScan')
                        : t('attendance.intends')}
                  </span>
                )}
              </span>
              <BeltBadge belt={e.belt} stripes={e.stripes} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function applyMark(r: ClassRoster, personId: string, present: boolean): ClassRoster {
  const entries = r.entries.map((e) =>
    e.personId === personId ? { ...e, present, source: present ? ('desk' as const) : null } : e,
  );
  return {
    entries,
    session: { ...r.session, presentCount: entries.filter((e) => e.present).length },
  };
}
