import { useMutation, useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import type { CheckinCodeResponse, CheckinResult, ScheduleWeek } from '@bjj/shared';
import { ErrorMessage } from '../../components/ErrorMessage';
import { api, ApiRequestError } from '../../lib/api';

/**
 * Reception screen (a tablet or the desk phone): a QR pointing at /checkin?code=…, re-fetched
 * every 30 s. The server rotates the code each minute and accepts it for 3, so a photo of the QR
 * sent to someone at home stops working quickly.
 */
export function CheckinDisplayPage() {
  const { t } = useTranslation();
  const code = useQuery({
    queryKey: ['checkin', 'code'],
    queryFn: () => api<CheckinCodeResponse>('/checkin/code'),
    refetchInterval: 30_000,
  });
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!code.data || !canvas.current) return;
    const url = `${window.location.origin}/checkin?code=${code.data.code}`;
    void QRCode.toCanvas(canvas.current, url, { width: 320, margin: 2 });
  }, [code.data]);
  return (
    <section className="flex flex-col items-center gap-4 py-4 text-center">
      <h1 className="text-2xl font-semibold">{t('checkin.displayTitle')}</h1>
      <canvas ref={canvas} className="rounded-xl bg-white" />
      <p className="max-w-xs text-slate-500">{t('checkin.displayHelp')}</p>
      <ErrorMessage error={code.error} />
    </section>
  );
}

/** Where the QR lands on the member's phone (after login, if needed — the URL survives it). */
export function CheckinPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const code = params.get('code') ?? '';
  const [chooseFrom, setChooseFrom] = useState<ScheduleWeek['people'] | null>(null);
  const checkin = useMutation({
    mutationFn: (personId?: string) =>
      api<CheckinResult>('/checkin', { method: 'POST', body: { code, personId } }),
    onError: async (e) => {
      if (e instanceof ApiRequestError && e.code === 'checkin.choose_person') {
        setChooseFrom((await api<ScheduleWeek>('/schedule')).people);
      }
    },
  });
  const started = useRef(false);
  useEffect(() => {
    // Once: StrictMode runs effects twice in dev, and a second POST would be harmless but noisy.
    if (code && !started.current) {
      started.current = true;
      checkin.mutate(undefined);
    }
  }, [code, checkin]);

  const needsChoice =
    checkin.error instanceof ApiRequestError && checkin.error.code === 'checkin.choose_person';
  return (
    <section className="flex flex-col gap-4 py-4 text-center">
      <h1 className="text-2xl font-semibold">{t('checkin.title')}</h1>
      {!code && <p>{t('checkin.missing')}</p>}
      {checkin.isPending && <p className="text-slate-500">{t('checkin.working')}</p>}
      {checkin.data && (
        <p className="rounded-xl bg-emerald-50 p-4 text-lg font-medium text-emerald-800">
          {t('checkin.done', { name: checkin.data.firstName, class: checkin.data.className })}
        </p>
      )}
      {needsChoice && chooseFrom ? (
        <div className="flex flex-col gap-2">
          <p className="font-medium">{t('checkin.who')}</p>
          {chooseFrom.map((p) => (
            <button
              key={p.personId}
              type="button"
              className="btn-primary"
              onClick={() => checkin.mutate(p.personId)}
            >
              {p.firstName}
            </button>
          ))}
        </div>
      ) : (
        <ErrorMessage error={checkin.error} />
      )}
      <Link to="/" className="btn-secondary">
        {t('checkin.home')}
      </Link>
    </section>
  );
}
