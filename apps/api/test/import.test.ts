import { describe, expect, it } from 'vitest';
import {
  importTemplateCsv,
  IMPORT_COLUMNS,
  mapHeader,
  parseCsv,
  parseDate,
  parseMonth,
  personKey,
  validateRow,
} from '@bjj/shared';

/** The notebook CSV parser and row validator: pure, no database. */
const TODAY = '2026-12-09';

const header = mapHeader([...IMPORT_COLUMNS]);
const row = (values: Partial<Record<(typeof IMPORT_COLUMNS)[number], string>>) =>
  IMPORT_COLUMNS.map((c) => values[c] ?? '');

describe('parseCsv', () => {
  it('detects ; , and tab, strips the BOM, and keeps quoted delimiters and line breaks', () => {
    expect(parseCsv('\uFEFFnombre;apellidos\r\nAna;"Pérez; López"\r\n')).toEqual([
      ['nombre', 'apellidos'],
      ['Ana', 'Pérez; López'],
    ]);
    expect(parseCsv('a,b\n"x ""y""",\n\n')).toEqual([
      ['a', 'b'],
      ['x "y"', ''],
    ]);
    expect(parseCsv('a\tb\n"line\nbreak"\tz')).toEqual([
      ['a', 'b'],
      ['line\nbreak', 'z'],
    ]);
  });

  it('skips blank lines, including rows of empty cells', () => {
    expect(parseCsv('a;b\n;\n\nx;y')).toEqual([
      ['a', 'b'],
      ['x', 'y'],
    ]);
  });
});

describe('mapHeader', () => {
  it('matches headers without case, accents or separators, and reports the rest', () => {
    const h = mapHeader(['Nombre', 'APELLIDOS', 'Fecha de alta', 'Cinturón', 'Observaciones']);
    expect(h.index).toEqual({ nombre: 0, apellidos: 1, fecha_alta: 2, cinturon: 3 });
    expect(h.unknown).toEqual(['Observaciones']);
    expect(h.missing).toEqual([]);
    expect(mapHeader(['nombre']).missing).toEqual(['apellidos']);
  });

  it('the template has every column, in order, ready for Spanish Excel', () => {
    const [cols] = parseCsv(importTemplateCsv());
    expect(cols).toEqual([...IMPORT_COLUMNS]);
    expect(importTemplateCsv().startsWith('\uFEFF')).toBe(true);
  });
});

describe('dates', () => {
  it('reads ISO and Spanish day-first dates and rejects impossible ones', () => {
    expect(parseDate('2024-03-07')).toBe('2024-03-07');
    expect(parseDate('7/3/2024')).toBe('2024-03-07');
    expect(parseDate('07-03-2024')).toBe('2024-03-07');
    expect(parseDate('31/02/2024')).toBeNull();
    expect(parseDate('2024/03/07')).toBeNull();
    expect(parseMonth('2026-11')).toBe('2026-11');
    expect(parseMonth('11/2026')).toBe('2026-11');
    expect(parseMonth('15/11/2026')).toBe('2026-11');
    expect(parseMonth('13/2026')).toBeNull();
  });
});

describe('validateRow', () => {
  it('fills defaults: adult, white belt, 0 stripes', () => {
    const r = validateRow(row({ nombre: ' Ana ', apellidos: 'Pérez  López' }), header, TODAY);
    expect(r.errors).toEqual([]);
    expect(r.draft).toMatchObject({
      kind: 'adult',
      firstName: 'Ana',
      lastName: 'Pérez López',
      belt: 'white',
      stripes: 0,
      planName: null,
    });
  });

  it('reads Spanish belt and kind names, and makes a row with a guardian a kid', () => {
    const r = validateRow(
      row({
        nombre: 'Pol',
        apellidos: 'Mora',
        cinturon: 'Amarillo',
        grados: '2',
        tutor_nombre: 'Clara',
        tutor_apellidos: 'Mora',
        tutor_email: 'CLARA@A.TEST',
      }),
      header,
      TODAY,
    );
    expect(r.draft).toMatchObject({
      kind: 'kid',
      belt: 'yellow',
      stripes: 2,
      guardian: { firstName: 'Clara', lastName: 'Mora', email: 'clara@a.test' },
    });
    expect(
      validateRow(
        row({ nombre: 'A', apellidos: 'B', tipo: 'Adulto', cinturon: 'marrón' }),
        header,
        TODAY,
      ).draft?.belt,
    ).toBe('brown');
  });

  it('reports every problem in the row with its column', () => {
    const r = validateRow(
      row({
        apellidos: 'X',
        tipo: 'niño',
        cinturon: 'azul',
        grados: '5',
        email: 'nope',
        fecha_nacimiento: '2030-01-01',
        dia_cobro: '31',
      }),
      header,
      TODAY,
    );
    expect(r.draft).toBeNull();
    expect(r.errors.map((e) => `${e.field}:${e.code}`)).toEqual([
      'nombre:required',
      'email:invalid_email',
      'cinturon:belt_not_for_kind',
      'grados:invalid_stripes',
      'fecha_nacimiento:future_date',
      'dia_cobro:invalid_billing_day',
      'tutor_nombre:guardian_required',
      'tutor_apellidos:guardian_required',
    ]);
  });

  it('checks "paid up to" against the plan, the joining date and today', () => {
    const base = { nombre: 'A', apellidos: 'B', fecha_alta: '01/03/2024' };
    const code = (v: Record<string, string>) =>
      validateRow(row({ ...base, ...v }), header, TODAY).errors.map((e) => e.code);
    expect(code({ plan: 'Mensual', pagado_hasta: '11/2026' })).toEqual([]);
    expect(code({ pagado_hasta: '11/2026' })).toEqual(['paid_without_plan']);
    expect(code({ plan: 'Mensual', pagado_hasta: '2028-01' })).toEqual(['too_far_ahead']);
    expect(code({ plan: 'Mensual', pagado_hasta: '2024-01' })).toEqual(['paid_before_joining']);
    expect(code({ plan: 'Mensual', pagado_hasta: 'ayer' })).toEqual(['invalid_month']);
    // No "paid up to" on an old member with a plan: allowed, but they would owe since joining.
    const w = validateRow(row({ ...base, plan: 'Mensual' }), header, TODAY).warnings;
    expect(w).toEqual([{ field: 'pagado_hasta', code: 'owes_since_joining' }]);
  });

  it('refuses guardian data on an adult', () => {
    const r = validateRow(
      row({ nombre: 'A', apellidos: 'B', tipo: 'adulto', tutor_nombre: 'C' }),
      header,
      TODAY,
    );
    expect(r.errors).toEqual([{ field: 'tutor_nombre', code: 'guardian_for_adult' }]);
  });
});

describe('personKey', () => {
  it('ignores case, accents and repeated spaces', () => {
    expect(personKey('José ', ' Núñez  García')).toBe(personKey('jose', 'nunez garcia'));
  });
});
