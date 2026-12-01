import { useTranslation } from 'react-i18next';
import type { Belt } from '@bjj/shared';

// Class names spelled out in full so Tailwind's scanner finds them (no string building).
const COLOR: Record<Belt, string> = {
  white: 'bg-white',
  grey: 'bg-gray-400',
  yellow: 'bg-yellow-400',
  orange: 'bg-orange-500',
  green: 'bg-green-600',
  blue: 'bg-blue-700',
  purple: 'bg-purple-700',
  brown: 'bg-amber-800',
  black: 'bg-neutral-900',
};

/**
 * A belt drawn like the real one: the colour, and the bar near the tip (black, or red on a black
 * belt) carrying one white stripe per degree. Reads at a glance on a list row.
 */
export function BeltBadge({ belt, stripes }: { belt: Belt; stripes: number }) {
  const { t } = useTranslation();
  const label = t('beltLabel', { belt: t(`belts.${belt}`).toLowerCase(), count: stripes });
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`inline-flex h-4 w-16 shrink-0 items-stretch justify-end overflow-hidden rounded-sm border border-slate-300 ${COLOR[belt]}`}
    >
      <span
        className={`mr-1.5 flex w-6 items-center justify-center gap-0.5 ${belt === 'black' ? 'bg-red-600' : 'bg-neutral-900'}`}
      >
        {Array.from({ length: stripes }, (_, i) => (
          <span key={i} className="h-full w-0.5 bg-white" />
        ))}
      </span>
    </span>
  );
}
