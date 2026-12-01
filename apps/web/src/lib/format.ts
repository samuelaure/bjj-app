const euro = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

export const formatCents = (cents: number) => euro.format(cents / 100);

/** 1170 → "19:30". Class times are stored as minutes after midnight, gym time zone. */
export const formatMinutes = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** "2026-12-01" → "1/12/2026" without going through Date (no time-zone shift on a plain date). */
export const formatDate = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${Number(d)}/${Number(m)}/${y}`;
};

const monthName = new Intl.DateTimeFormat('es-ES', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
/** "2026-12" → "Diciembre de 2026". Upper-cases only the first letter: CSS `capitalize` turned
 * it into "Diciembre De 2026". */
export const formatMonth = (month: string) => {
  const s = monthName.format(new Date(`${month}-01T00:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/**
 * Lower-case, accents stripped: "José Núñez" and "jose nunez" compare equal. Search runs on the
 * device over the whole roster (see MembersService.list), so it must forgive missing accents,
 * which phone keyboards make easy to skip.
 */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

export const matches = (query: string, ...fields: Array<string | null | undefined>) => {
  const q = fold(query.trim());
  if (!q) return true;
  const hay = fold(fields.filter(Boolean).join(' '));
  return q.split(/\s+/).every((word) => hay.includes(word));
};
