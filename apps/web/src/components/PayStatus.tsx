import { useTranslation } from 'react-i18next';
import type { PaymentStatus } from '@bjj/shared';
import { IconAlert, IconCheck, IconClock, IconDot, IconPause } from './icons';
import { StatusPill, type Tone } from './ui';

export const PAY_TONE: Record<PaymentStatus, Tone> = {
  paid: 'ok',
  pending: 'warn',
  overdue: 'danger',
  inactive: 'neutral',
  no_plan: 'neutral',
};

const ICON: Record<PaymentStatus, typeof IconCheck> = {
  paid: IconCheck,
  pending: IconClock,
  overdue: IconAlert,
  inactive: IconPause,
  no_plan: IconDot,
};

/** Payment status as colour + glyph + word, the same everywhere it appears. */
export function PayStatusPill({ status, size }: { status: PaymentStatus; size?: 'sm' | 'md' }) {
  const { t } = useTranslation();
  const Icon = ICON[status];
  return (
    <StatusPill tone={PAY_TONE[status]} size={size} icon={<Icon className="size-3.5" />}>
      {t(`payStatus.${status}`)}
    </StatusPill>
  );
}
