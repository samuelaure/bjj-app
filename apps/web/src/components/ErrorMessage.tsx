import { useTranslation } from 'react-i18next';
import { errorKey } from '../lib/api';
import { IconAlert } from './icons';

/** What failed, in words, and — when the caller can — a way to try again. */
export function ErrorMessage({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  if (!error) return null;
  // Keys come from the server at runtime, so they cannot be checked at compile time; an unknown
  // code falls back to the generic message instead of rendering the raw key.
  const message = t(errorKey(error) as 'errors.generic', { defaultValue: t('errors.generic') });
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-lg border border-danger/25 bg-danger-soft p-3 text-sm text-danger"
    >
      <IconAlert className="mt-0.5 size-5 shrink-0" />
      <p className="flex-1 font-medium">{message}</p>
      {onRetry && (
        <button
          type="button"
          className="font-semibold underline underline-offset-2"
          onClick={onRetry}
        >
          {t('actions.retry')}
        </button>
      )}
    </div>
  );
}
