import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import type { ClassRoster, ScanResult } from '@bjj/shared';
import { QrScanner } from '../../components/QrScanner';
import { BeltBadge, beltColor } from '../../components/BeltBadge';
import { ErrorMessage } from '../../components/ErrorMessage';
import { IconBack, IconCheck, IconScan } from '../../components/icons';
import { Avatar, EmptyState, Loading, SearchField } from '../../components/ui';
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
  const total = roster.data?.entries.length ?? 0;
  const present = session?.presentCount ?? 0;
  return (
    <section className="flex flex-col gap-3">
      <div className="sticky-bar z-20 -mx-4 flex flex-col gap-3 border-b border-line bg-canvas/95 px-4 pt-2 pb-3 backdrop-blur md:top-0 md:mx-0 md:rounded-b-[var(--radius-card)] md:px-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn-ghost -ml-2 size-11 shrink-0 px-0"
            aria-label={t('actions.back')}
            onClick={() => void navigate('/')}
          >
            <IconBack className="size-6" />
          </button>
          {session && (
            <div className="min-w-0 flex-1">
              <h1 className="display truncate text-2xl">{session.name}</h1>
              <p className="num text-sm text-ink-3">
                {formatMinutes(session.startMinute)}
                {' – '}
                {formatMinutes(session.endMinute)}
              </p>
            </div>
          )}
          {!scanning && (
            <button
              type="button"
              className="btn-primary shrink-0 px-3"
              onClick={() => setScanning(true)}
            >
              <IconScan className="size-5" />
              {t('attendance.scan')}
            </button>
          )}
        </div>
        {session && (
          <div className="flex items-center gap-3" aria-live="polite">
            <p className="num shrink-0 text-sm text-ink-2">
              <span className="display text-2xl text-ink">{present}</span>
              <span className="text-ink-3">{` / ${total} `}</span>
              {t('ux.presentShort')}
            </p>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-sunken" aria-hidden>
              <span
                className="block h-full rounded-full bg-ok transition-[width] duration-300"
                style={{ width: `${total ? (present / total) * 100 : 0}%` }}
              />
            </span>
          </div>
        )}
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder={t('attendance.searchPlaceholder')}
        />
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
        <p
          role="status"
          className="flex items-center gap-2 rounded-lg bg-ok-soft p-3 text-sm font-semibold text-ok"
        >
          <IconCheck className="size-5" />
          {scanMsg}
        </p>
      )}
      <ErrorMessage error={scan.error} />
      <ErrorMessage error={roster.error ?? mark.error} onRetry={() => void roster.refetch()} />
      {roster.isPending && <Loading rows={6} />}
      {roster.data && roster.data.entries.length === 0 && (
        <EmptyState title={t('attendance.noMembers')} />
      )}
      {roster.data && roster.data.entries.length > 0 && (
        <p className="text-sm text-ink-3">{t('attendance.tapHelp')}</p>
      )}

      <ul className="flex flex-col gap-2">
        {entries.map((e) => (
          <li key={e.personId}>
            <button
              type="button"
              aria-pressed={e.present}
              onClick={() => mark.mutate({ personId: e.personId, present: !e.present })}
              className={`flex min-h-18 w-full items-center gap-3 rounded-[var(--radius-card)] border-2 px-3 text-left transition-colors ${e.present ? 'border-ok bg-ok-soft' : 'border-transparent bg-surface shadow-[var(--shadow-card)] active:bg-sunken'}`}
            >
              <span className="relative shrink-0">
                <Avatar first={e.firstName} last={e.lastName} ring={beltColor(e.belt)} />
                {e.present && (
                  <span
                    aria-hidden
                    className="animate-mark absolute -right-1 -bottom-1 flex size-6 items-center justify-center rounded-full border-2 border-surface bg-ok text-surface"
                  >
                    <IconCheck className="size-3.5" />
                  </span>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">
                  {e.firstName} {e.lastName}
                </span>
                <span className="mt-1 flex items-center gap-2">
                  <BeltBadge belt={e.belt} stripes={e.stripes} size="sm" />
                  {(e.source === 'qr' || e.source === 'scan' || (e.intends && !e.present)) && (
                    <span
                      className={`truncate text-xs font-semibold ${e.source ? 'text-ok' : 'text-info'}`}
                    >
                      {e.source === 'qr'
                        ? t('attendance.viaQr')
                        : e.source === 'scan'
                          ? t('attendance.viaScan')
                          : t('attendance.intends')}
                    </span>
                  )}
                </span>
              </span>
              <span
                aria-hidden
                className={`flex size-11 shrink-0 items-center justify-center rounded-full border-2 ${e.present ? 'border-ok bg-ok text-surface' : 'border-line-strong/50 text-transparent'}`}
              >
                <IconCheck className="size-6" />
              </span>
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
