import { useTranslation } from 'react-i18next';
import { errorKey } from '../lib/api';

export function ErrorMessage({ error }: { error: unknown }) {
  const { t } = useTranslation();
  if (!error) return null;
  // Keys come from the server at runtime, so they cannot be checked at compile time; an unknown
  // code falls back to the generic message instead of rendering the raw key.
  const message = t(errorKey(error) as 'errors.generic', { defaultValue: t('errors.generic') });
  return (
    <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
      {message}
    </p>
  );
}
