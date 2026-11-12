import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
}

const DISMISS_KEY = 'install-hint-dismissed';

/**
 * Android/Chrome fires beforeinstallprompt, so a real install button is possible. iOS Safari has
 * no such event and no API to install: the only route is Share → Add to Home Screen, so on iOS we
 * can only explain it. Hidden when already running installed (standalone).
 */
export function InstallHint() {
  const { t } = useTranslation();
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === '1');

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (standalone || dismissed || (!deferred && !isIos)) return null;

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, '1');
    setDismissed(true);
  };

  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-amber-50 px-4 py-3 text-sm">
      {deferred ? (
        <button type="button" className="btn-primary" onClick={() => void deferred.prompt()}>
          {t('install.android')}
        </button>
      ) : (
        <p className="flex-1">{t('install.ios')}</p>
      )}
      <button type="button" className="btn-secondary" onClick={dismiss}>
        {t('install.dismiss')}
      </button>
    </div>
  );
}
