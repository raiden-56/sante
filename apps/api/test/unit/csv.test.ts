import { describe, expect, it } from 'vitest';
import { escapeCsvField, parseCsv, parseCsvObjects, stringifyCsv } from '../../src/lib/csv.js';

describe('escapeCsvField', () => {
  it('leaves plain values alone', () => {
    expect(escapeCsvField('Toor Dal')).toBe('Toor Dal');
    expect(escapeCsvField(42)).toBe('42');
    expect(escapeCsvField(-5)).toBe('-5');
    expect(escapeCsvField(true)).toBe('true');
  });

  it('renders null/undefined/NaN as empty', () => {
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(undefined)).toBe('');
    expect(escapeCsvField(Number.NaN)).toBe('');
  });

  it('quotes commas, quotes and newlines', () => {
    expect(escapeCsvField('Rice, 5 kg')).toBe('"Rice, 5 kg"');
    expect(escapeCsvField('12" ruler')).toBe('"12"" ruler"');
    expect(escapeCsvField('line1\nline2')).toBe('"line1\nline2"');
  });

  it('neutralises spreadsheet formulas in strings', () => {
    expect(escapeCsvField('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(escapeCsvField('+91 99000')).toBe("'+91 99000");
    expect(escapeCsvField('@cmd')).toBe("'@cmd");
    expect(escapeCsvField('=1+1', false)).toBe('=1+1');
  });

  it('serialises dates as ISO strings', () => {
    expect(escapeCsvField(new Date('2026-01-02T03:04:05.000Z'))).toBe('2026-01-02T03:04:05.000Z');
  });
});

describe('stringifyCsv', () => {
  it('writes a header row and CRLF line endings', () => {
    const csv = stringifyCsv(
      [
        { sku: 'SN-ONION-1', name: 'Onion, red', qty: 4 },
        { sku: 'SN-TOOR-DAL-1', name: 'Toor "premium" dal', qty: 0 },
      ],
      [{ key: 'sku' }, { key: 'name', header: 'Product' }, { key: 'qty' }],
    );
    expect(csv).toBe('sku,Product,qty\r\nSN-ONION-1,"Onion, red",4\r\nSN-TOOR-DAL-1,"Toor ""premium"" dal",0\r\n');
  });

  it('can prefix a BOM for Excel', () => {
    expect(stringifyCsv([], [{ key: 'a' }], { bom: true }).startsWith('﻿a')).toBe(true);
  });
});

describe('parseCsv', () => {
  it('parses simple rows with LF and CRLF', () => {
    expect(parseCsv('a,b\n1,2\r\n3,4')).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
    ]);
  });

  it('handles quoted fields with commas, escaped quotes and newlines', () => {
    expect(parseCsv('name,note\n"Rice, 5 kg","He said ""fresh""\nnext line"\n')).toEqual([
      ['name', 'note'],
      ['Rice, 5 kg', 'He said "fresh"\nnext line'],
    ]);
  });

  it('keeps empty fields and skips blank lines', () => {
    expect(parseCsv('a,b,c\n1,,3\n\n,,\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', '', '3'],
      ['', '', ''],
    ]);
  });

  it('strips a UTF-8 BOM and keeps Kannada text', () => {
    expect(parseCsv('﻿sku,name\nSN-RAGI-1,ರಾಗಿ')).toEqual([
      ['sku', 'name'],
      ['SN-RAGI-1', 'ರಾಗಿ'],
    ]);
  });

  it('throws on an unterminated quote', () => {
    expect(() => parseCsv('a\n"oops')).toThrow(/Unterminated/);
  });

  it('round-trips stringify → parse', () => {
    const rows = [{ a: 'x,y', b: 'say "hi"', c: 'multi\nline' }];
    const parsed = parseCsv(stringifyCsv(rows, [{ key: 'a' }, { key: 'b' }, { key: 'c' }]));
    expect(parsed[1]).toEqual(['x,y', 'say "hi"', 'multi\nline']);
  });
});

describe('parseCsvObjects', () => {
  it('normalises headers and reports spreadsheet row numbers', () => {
    const r = parseCsvObjects(' SKU , Discount Pct ,stock\nSN-A-1, 5 ,10\nSN-B-1\n');
    expect(r.headers).toEqual(['sku', 'discount_pct', 'stock']);
    expect(r.rows).toEqual([
      { row: 2, values: { sku: 'SN-A-1', discount_pct: '5', stock: '10' } },
      { row: 3, values: { sku: 'SN-B-1', discount_pct: '', stock: '' } },
    ]);
  });

  it('returns nothing for empty input', () => {
    expect(parseCsvObjects('')).toEqual({ headers: [], rows: [] });
  });
});
