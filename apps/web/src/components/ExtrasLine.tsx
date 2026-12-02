import { useTranslation } from 'react-i18next';
import type { ExtraCharges } from '@bjj/shared';
import { formatDate } from '../lib/format';

/** Insurance and registration status, one line each; nothing when the gym has not set them. */
export function ExtrasLine(props: { extras: ExtraCharges; commitmentEndsOn?: string | null }) {
  const { t } = useTranslation();
  const { insurance, registration } = props.extras;
  const tone = (due: boolean) => (due ? 'text-amber-700' : 'text-emerald-700');
  return (
    <ul className="flex flex-col gap-0.5 text-sm">
      {insurance.status !== 'none' && (
        <li className={tone(insurance.status === 'due')}>
          {t('extras.insurance')}
          {': '}
          {insurance.status === 'paid'
            ? insurance.renewsOn
              ? t('extras.paidUntil', { date: formatDate(insurance.renewsOn) })
              : t('extras.paid')
            : t('extras.due')}
        </li>
      )}
      {registration !== 'none' && (
        <li className={tone(registration === 'due')}>
          {t('extras.registration')}
          {': '}
          {registration === 'paid' ? t('extras.paid') : t('extras.due')}
        </li>
      )}
      {props.commitmentEndsOn && (
        <li className="text-slate-600">
          {t('extras.commitment', { date: formatDate(props.commitmentEndsOn) })}
        </li>
      )}
    </ul>
  );
}
