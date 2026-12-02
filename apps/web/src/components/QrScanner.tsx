import QrScannerLib from 'qr-scanner';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Camera QR reader. Explains why the camera is needed *before* the browser's permission prompt
 * (asked for 2026-12-02: a bare system prompt gets refused), and says plainly what to do if it was
 * refused. qr-scanner (MIT) uses the native BarcodeDetector where it exists and its own decoder
 * elsewhere — iPhone Safari has no BarcodeDetector.
 *
 * `onCode` gets every distinct code read; the same code is ignored for 3 s so holding a card in
 * front of the camera does not fire twenty requests.
 */
export function QrScanner(props: { onCode: (text: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const [error, setError] = useState<'denied' | 'nocamera' | null>(null);
  const last = useRef<{ text: string; at: number } | null>(null);
  // Latest callback without restarting the camera when the parent re-renders.
  const onCode = useRef(props.onCode);
  useEffect(() => {
    onCode.current = props.onCode;
  });

  useEffect(() => {
    if (!started || !video.current) return;
    const scanner = new QrScannerLib(
      video.current,
      (r) => {
        const now = Date.now();
        if (last.current && last.current.text === r.data && now - last.current.at < 3000) return;
        last.current = { text: r.data, at: now };
        onCode.current(r.data);
      },
      { preferredCamera: 'environment', highlightScanRegion: true, returnDetailedScanResult: true },
    );
    scanner.start().catch((e: unknown) => {
      const name = e instanceof Error ? e.name : String(e);
      setError(/NotAllowed|Permission/i.test(name) ? 'denied' : 'nocamera');
    });
    return () => scanner.destroy();
  }, [started]);

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3">
      {!started ? (
        <>
          <p className="text-sm text-slate-700">{t('scanner.why')}</p>
          <button type="button" className="btn-primary" onClick={() => setStarted(true)}>
            {t('scanner.start')}
          </button>
        </>
      ) : error ? (
        <p className="text-sm text-red-700">
          {error === 'denied' ? t('scanner.denied') : t('scanner.noCamera')}
        </p>
      ) : (
        <video
          ref={video}
          className="aspect-square w-full rounded-lg bg-black object-cover"
          muted
          playsInline
        />
      )}
      <button type="button" className="btn-secondary" onClick={props.onClose}>
        {t('actions.close')}
      </button>
    </div>
  );
}
