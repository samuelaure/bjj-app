import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SORT_KEYS, type SortKey } from '../lib/format';

export const SORT_LABEL: Record<SortKey, 'nameAsc' | 'nameDesc' | 'beltDesc' | 'beltAsc'> = {
  'name-asc': 'nameAsc',
  'name-desc': 'nameDesc',
  'belt-desc': 'beltDesc',
  'belt-asc': 'beltAsc',
};

/** Remembered per list on this device, so the desk does not re-pick it on every visit. */
export function useSort(list: string, fallback: SortKey = 'name-asc') {
  const key = `bjj.sort.${list}`;
  const [sort, setSort] = useState<SortKey>(() => {
    const saved = localStorage.getItem(key) as SortKey | null;
    return saved && SORT_KEYS.includes(saved) ? saved : fallback;
  });
  return [
    sort,
    (v: SortKey) => {
      localStorage.setItem(key, v);
      setSort(v);
    },
  ] as const;
}

export function SortSelect(props: { value: SortKey; onChange: (v: SortKey) => void }) {
  const { t } = useTranslation();
  return (
    <select
      aria-label={t('sort.label')}
      className="field min-h-10 w-34 shrink-0 py-1 text-sm md:w-auto"
      value={props.value}
      onChange={(e) => props.onChange(e.target.value as SortKey)}
    >
      {SORT_KEYS.map((k) => (
        <option key={k} value={k}>
          {t(`sort.${SORT_LABEL[k]}`)}
        </option>
      ))}
    </select>
  );
}
