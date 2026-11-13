import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export function CopyLink({ url }: { url: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex gap-2">
      <input
        className="field font-mono text-xs"
        readOnly
        value={url}
        onFocus={(e) => e.target.select()}
      />
      <button
        type="button"
        className="btn-secondary shrink-0"
        onClick={() => {
          void navigator.clipboard.writeText(url).then(() => setCopied(true));
        }}
      >
        {copied ? t('actions.copied') : t('actions.copy')}
      </button>
    </div>
  );
}
