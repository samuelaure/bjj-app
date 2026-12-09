import { z } from 'zod';
import { beltsFor, MAX_STRIPES, type Belt, type MemberKind } from './members.js';

/**
 * CSV import of the gym's paper notebook (plan-2026-12-09). The parser and the row validator are
 * pure and live here so the server (the only one that decides) and any future client check share
 * one definition. The header names are the file format, not interface text: they are matched
 * without case, accents, spaces or underscores, so "Fecha de alta" finds `fecha_alta`.
 */
export const IMPORT_COLUMNS = [
  'nombre',
  'apellidos',
  'tipo',
  'cinturon',
  'grados',
  'fecha_nacimiento',
  'telefono',
  'email',
  'plan',
  'dia_cobro',
  'fecha_alta',
  'pagado_hasta',
  'tutor_nombre',
  'tutor_apellidos',
  'tutor_telefono',
  'tutor_email',
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];
export const REQUIRED_IMPORT_COLUMNS: readonly ImportColumn[] = ['nombre', 'apellidos'];

/** Other spellings people write in a notebook's header row. */
const ALIASES: Record<string, ImportColumn> = {
  name: 'nombre',
  firstname: 'nombre',
  apellido: 'apellidos',
  lastname: 'apellidos',
  surname: 'apellidos',
  kind: 'tipo',
  cinturon: 'cinturon',
  belt: 'cinturon',
  cinta: 'cinturon',
  grado: 'grados',
  stripes: 'grados',
  nacimiento: 'fecha_nacimiento',
  birthdate: 'fecha_nacimiento',
  telefono: 'telefono',
  movil: 'telefono',
  phone: 'telefono',
  correo: 'email',
  mail: 'email',
  diadecobro: 'dia_cobro',
  diapago: 'dia_cobro',
  alta: 'fecha_alta',
  pagadohasta: 'pagado_hasta',
  tutor: 'tutor_nombre',
};

/** At most this many rows per file: a gym has tens to a few hundred members. */
export const MAX_IMPORT_ROWS = 1000;

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

/** "Fecha de alta" → "fechaalta": separators and Spanish articles/prepositions dropped. */
const headerKey = (s: string) =>
  fold(s)
    .split(/[\s_\-.]+/)
    .filter((w) => w && !['de', 'del', 'la', 'el', 'los', 'las'].includes(w))
    .join('');

/** "José  Núñez " → "jose nunez": the key duplicates are found by. */
export const personKey = (firstName: string, lastName: string) =>
  fold(`${firstName} ${lastName}`).replace(/\s+/g, ' ');

/**
 * RFC 4180 CSV: quoted fields with "" escapes and line breaks inside quotes. The delimiter is
 * whichever of `;` `,` or tab appears most in the first line outside quotes — Spanish Excel saves
 * with `;`, Google Sheets with `,`. A UTF-8 BOM is dropped. Blank lines are skipped.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const outside = firstLine.replace(/"[^"]*"/g, '');
  const counts = [';', ',', '\t'].map((d) => [d, outside.split(d).length - 1] as const);
  const delimiter = counts.reduce((a, b) => (b[1] > a[1] ? b : a))[0];

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

export type HeaderMap = {
  /** Column → index in the row. */
  index: Partial<Record<ImportColumn, number>>;
  /** Header cells that match no column (ignored, reported). */
  unknown: string[];
  missing: ImportColumn[];
};

export function mapHeader(header: string[]): HeaderMap {
  const byKey = new Map<string, ImportColumn>();
  for (const c of IMPORT_COLUMNS) byKey.set(headerKey(c), c);
  for (const [alias, c] of Object.entries(ALIASES)) byKey.set(headerKey(alias), c);
  const index: HeaderMap['index'] = {};
  const unknown: string[] = [];
  header.forEach((h, i) => {
    const c = byKey.get(headerKey(h));
    if (c && index[c] === undefined) index[c] = i;
    else if (h.trim() !== '') unknown.push(h.trim());
  });
  const missing = REQUIRED_IMPORT_COLUMNS.filter((c) => index[c] === undefined);
  return { index, unknown, missing };
}

/** Error and warning codes, translated by the client (import.error.<code>, import.warning.<code>). */
export type ImportIssue = { field: ImportColumn | null; code: string };

/** A row that passed validation, before plan lookup and duplicate checks (server side). */
export type ImportDraft = {
  kind: MemberKind;
  firstName: string;
  lastName: string;
  belt: Belt;
  stripes: number;
  birthDate: string | null;
  phone: string | null;
  email: string | null;
  planName: string | null;
  billingDay: number | null;
  joinedOn: string | null;
  /** YYYY-MM: last month already paid per the notebook. */
  paidThrough: string | null;
  guardian: {
    firstName: string;
    lastName: string;
    phone: string | null;
    email: string | null;
  } | null;
};

const BELT_NAMES: Record<string, Belt> = {
  blanco: 'white',
  blanca: 'white',
  white: 'white',
  gris: 'grey',
  grey: 'grey',
  gray: 'grey',
  amarillo: 'yellow',
  amarilla: 'yellow',
  yellow: 'yellow',
  naranja: 'orange',
  orange: 'orange',
  verde: 'green',
  green: 'green',
  azul: 'blue',
  blue: 'blue',
  morado: 'purple',
  morada: 'purple',
  purpura: 'purple',
  purple: 'purple',
  marron: 'brown',
  brown: 'brown',
  negro: 'black',
  negra: 'black',
  black: 'black',
};

const KIND_NAMES: Record<string, MemberKind> = {
  adulto: 'adult',
  adulta: 'adult',
  adult: 'adult',
  a: 'adult',
  nino: 'kid',
  nina: 'kid',
  ninos: 'kid',
  infantil: 'kid',
  kid: 'kid',
  n: 'kid',
};

const emailSchema = z.email();

const pad = (n: number) => String(n).padStart(2, '0');

/** "2024-03-07", "7/3/2024", "07-03-2024" → "2024-03-07"; null when not a real date. */
export function parseDate(s: string): string | null {
  const v = s.trim();
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else {
    match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
    if (!match) return null;
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return null;
  }
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** "2026-11", "11/2026", "11-2026", or a full date (its month) → "2026-11". */
export function parseMonth(s: string): string | null {
  const v = s.trim();
  let match = /^(\d{4})-(\d{1,2})$/.exec(v);
  if (match) {
    const m = Number(match[2]);
    return m >= 1 && m <= 12 ? `${match[1]}-${pad(m)}` : null;
  }
  match = /^(\d{1,2})[/.-](\d{4})$/.exec(v);
  if (match) {
    const m = Number(match[1]);
    return m >= 1 && m <= 12 ? `${match[2]}-${pad(m)}` : null;
  }
  return parseDate(v)?.slice(0, 7) ?? null;
}

/**
 * Validates one data row on its own (no database). `today` is the gym's local date (YYYY-MM-DD),
 * so "in the future" means the gym's calendar, not the server's.
 */
export function validateRow(
  cells: string[],
  header: HeaderMap,
  today: string,
): { draft: ImportDraft | null; errors: ImportIssue[]; warnings: ImportIssue[] } {
  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];
  const get = (c: ImportColumn) => {
    const i = header.index[c];
    return i === undefined ? '' : (cells[i] ?? '').trim();
  };
  const text = (c: ImportColumn, max: number, required = false) => {
    const v = get(c).replace(/\s+/g, ' ');
    if (!v) {
      if (required) errors.push({ field: c, code: 'required' });
      return null;
    }
    if (v.length > max) {
      errors.push({ field: c, code: 'too_long' });
      return null;
    }
    return v;
  };
  const email = (c: ImportColumn) => {
    const v = get(c).toLowerCase();
    if (!v) return null;
    if (v.length > 254 || !emailSchema.safeParse(v).success) {
      errors.push({ field: c, code: 'invalid_email' });
      return null;
    }
    return v;
  };

  const firstName = text('nombre', 80, true);
  const lastName = text('apellidos', 120, true);
  const phone = text('telefono', 30);
  const mail = email('email');

  const gFirst = text('tutor_nombre', 80);
  const gLast = text('tutor_apellidos', 120);
  const gPhone = text('tutor_telefono', 30);
  const gMail = email('tutor_email');
  const hasGuardian = Boolean(gFirst || gLast || gPhone || gMail);

  let kind: MemberKind = hasGuardian ? 'kid' : 'adult';
  const rawKind = get('tipo');
  if (rawKind) {
    const k = KIND_NAMES[fold(rawKind)];
    if (k) kind = k;
    else errors.push({ field: 'tipo', code: 'invalid_kind' });
  }

  let belt: Belt = 'white';
  const rawBelt = get('cinturon');
  if (rawBelt) {
    const b = BELT_NAMES[fold(rawBelt).replace(/\s+/g, '')];
    if (!b) errors.push({ field: 'cinturon', code: 'invalid_belt' });
    else if (!beltsFor(kind).includes(b))
      errors.push({ field: 'cinturon', code: 'belt_not_for_kind' });
    else belt = b;
  }

  let stripes = 0;
  const rawStripes = get('grados');
  if (rawStripes) {
    const n = Number(rawStripes);
    if (!Number.isInteger(n) || n < 0 || n > MAX_STRIPES) {
      errors.push({ field: 'grados', code: 'invalid_stripes' });
    } else stripes = n;
  }

  const date = (c: ImportColumn) => {
    const v = get(c);
    if (!v) return null;
    const d = parseDate(v);
    if (!d) errors.push({ field: c, code: 'invalid_date' });
    else if (d > today) errors.push({ field: c, code: 'future_date' });
    return d && d <= today ? d : null;
  };
  const birthDate = date('fecha_nacimiento');
  const joinedOn = date('fecha_alta');

  const planName = text('plan', 80);

  let billingDay: number | null = null;
  const rawDay = get('dia_cobro');
  if (rawDay) {
    const n = Number(rawDay);
    if (!Number.isInteger(n) || n < 1 || n > 28) {
      errors.push({ field: 'dia_cobro', code: 'invalid_billing_day' });
    } else billingDay = n;
  }

  let paidThrough: string | null = null;
  const rawPaid = get('pagado_hasta');
  if (rawPaid) {
    paidThrough = parseMonth(rawPaid);
    if (!paidThrough) errors.push({ field: 'pagado_hasta', code: 'invalid_month' });
    else if (!planName) errors.push({ field: 'pagado_hasta', code: 'paid_without_plan' });
    else if (paidThrough > addMonths(today.slice(0, 7), 12)) {
      errors.push({ field: 'pagado_hasta', code: 'too_far_ahead' });
    } else if (paidThrough < (joinedOn ?? today).slice(0, 7)) {
      // Billing counts from the joining date (today when the column is empty), so a month
      // before it would mean nothing — almost always a missing fecha_alta.
      errors.push({ field: 'pagado_hasta', code: 'paid_before_joining' });
    }
  } else if (planName && (joinedOn ?? today).slice(0, 7) < today.slice(0, 7)) {
    // Without it, billing counts from the joining month: an old member would show as owing.
    warnings.push({ field: 'pagado_hasta', code: 'owes_since_joining' });
  }

  let guardian: ImportDraft['guardian'] = null;
  if (kind === 'kid') {
    if (!gFirst) errors.push({ field: 'tutor_nombre', code: 'guardian_required' });
    if (!gLast) errors.push({ field: 'tutor_apellidos', code: 'guardian_required' });
    if (gFirst && gLast)
      guardian = { firstName: gFirst, lastName: gLast, phone: gPhone, email: gMail };
  } else if (hasGuardian) {
    errors.push({ field: 'tutor_nombre', code: 'guardian_for_adult' });
  }

  if (errors.length > 0 || !firstName || !lastName) return { draft: null, errors, warnings };
  return {
    draft: {
      kind,
      firstName,
      lastName,
      belt,
      stripes,
      birthDate,
      phone,
      email: mail,
      planName,
      billingDay,
      joinedOn,
      paidThrough,
      guardian,
    },
    errors,
    warnings,
  };
}

const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

/** Template the page offers: header only, `;` and a BOM so Excel in Spanish opens it right. */
export const importTemplateCsv = () => `\uFEFF${IMPORT_COLUMNS.join(';')}\r\n`;

export const importRequestSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  // ~100 kB of JSON is the body limit; this is the readable cap below it.
  csv: z.string().min(1).max(95_000),
  /** On confirm: the SHA-256 the preview returned, so a changed file is not imported unseen. */
  fileHash: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});
export type ImportRequest = z.infer<typeof importRequestSchema>;

export type ImportRowStatus = 'new' | 'existing' | 'error';

export type ImportPreviewRow = {
  /** Line in the file (1 = header), as a spreadsheet shows it. */
  line: number;
  status: ImportRowStatus;
  name: string;
  kind: MemberKind | null;
  belt: Belt | null;
  stripes: number;
  planName: string | null;
  paidThrough: string | null;
  guardianName: string | null;
  /** For "existing": the member it matched, to open their page. */
  existingId: string | null;
  errors: ImportIssue[];
  warnings: ImportIssue[];
};

export type ImportPreview = {
  fileHash: string;
  /** When this exact file was imported before, if it was. */
  importedBefore: string | null;
  unknownColumns: string[];
  missingColumns: ImportColumn[];
  /** File-level problem (empty, too many rows, missing columns): nothing can be imported. */
  fileError: string | null;
  counts: { new: number; existing: number; error: number };
  rows: ImportPreviewRow[];
};

export type ImportResult = {
  importId: string;
  created: number;
  skipped: number;
  guardiansCreated: number;
};
