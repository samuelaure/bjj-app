import { useTranslation } from 'react-i18next';
import type { Belt } from '@bjj/shared';

/**
 * Belt colours are fixed hex values, not theme tokens: a blue belt is the same blue on the light
 * and the dark theme. The outline (line-strong) keeps the white belt visible on white and the
 * black belt visible on the dark theme (WCAG 1.4.11, 3:1 for the shape).
 */
const COLOR: Record<Belt, string> = {
  white: '#f7f7f4',
  grey: '#9a9a9a',
  yellow: '#f2c11d',
  orange: '#ef7a1a',
  green: '#2f8f3a',
  blue: '#1f4fbf',
  purple: '#6b2fa8',
  brown: '#7a4a24',
  black: '#141414',
};

const SIZE = {
  sm: { belt: 'h-3.5 w-14', bar: 'w-6 mr-1.5 gap-[3px]', stripe: 'w-[2px]' },
  md: { belt: 'h-4 w-16', bar: 'w-7 mr-1.5 gap-[3px]', stripe: 'w-[2px]' },
  lg: { belt: 'h-6 w-28', bar: 'w-11 mr-3 gap-1', stripe: 'w-[3px]' },
} as const;

/**
 * A belt drawn like the real one: the colour, and the bar near the tip (black, or red on a black
 * belt) carrying one white stripe per degree. Reads at a glance on a list row.
 */
export function BeltBadge({
  belt,
  stripes,
  size = 'md',
}: {
  belt: Belt;
  stripes: number;
  size?: keyof typeof SIZE;
}) {
  const { t } = useTranslation();
  const label = t('beltLabel', { belt: t(`belts.${belt}`).toLowerCase(), count: stripes });
  const s = SIZE[size];
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      style={{ backgroundColor: COLOR[belt] }}
      className={`inline-flex shrink-0 items-stretch justify-end overflow-hidden rounded-[3px] ring-1 ring-line-strong/60 ring-inset ${s.belt}`}
    >
      <span
        style={{ backgroundColor: belt === 'black' ? '#c8231b' : '#141414' }}
        className={`flex items-center justify-center ${s.bar}`}
      >
        {Array.from({ length: stripes }, (_, i) => (
          <span key={i} className={`h-full bg-white ${s.stripe}`} style={{ background: '#fff' }} />
        ))}
      </span>
    </span>
  );
}

/** The belt's colour for other marks (an avatar ring), same fixed palette. */
export const beltColor = (belt: Belt) => COLOR[belt];
