/**
 * Small dependency-free CSV helpers (RFC 4180 style).
 *  - Fields containing a comma, quote, CR or LF are wrapped in double quotes; quotes are doubled.
 *  - Values that a spreadsheet would execute as a formula (=, +, -, @, tab, CR) are prefixed with a
 *    single quote when `safe` is on (default) to prevent CSV injection when the file is opened in Excel.
 *  - parse() accepts CRLF or LF line endings, quoted fields with embedded newlines, and a UTF-8 BOM.
 */

export type CsvValue = string | number | boolean | null | undefined | Date;

const FORMULA_START = /^[=+\-@\t\r]/;

export function escapeCsvField(value: CsvValue, safe = true): string {
  if (value === null || value === undefined) return '';
  let s: string;
  if (value instanceof Date) s = value.toISOString();
  else if (typeof value === 'number') s = Number.isFinite(value) ? String(value) : '';
  else s = String(value);
  // Negative numbers are data, not formulas – only guard strings.
  if (safe && typeof value === 'string' && FORMULA_START.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Serialise rows. `columns` fixes the header order; values are read by key. */
export function stringifyCsv<T extends Record<string, CsvValue>>(
  rows: T[],
  columns: Array<{ key: keyof T & string; header?: string }>,
  opts: { safe?: boolean; bom?: boolean } = {},
): string {
  const safe = opts.safe ?? true;
  const lines = [columns.map((c) => escapeCsvField(c.header ?? c.key, false)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => escapeCsvField(row[c.key], safe)).join(','));
  return (opts.bom ? '﻿' : '') + lines.join('\r\n') + '\r\n';
}

/** Parse CSV text into an array of string arrays (records). Blank lines are skipped. */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;

  const endField = () => {
    record.push(field);
    field = '';
    fieldStarted = false;
  };
  const endRecord = () => {
    endField();
    if (!(record.length === 1 && record[0] === '')) records.push(record);
    record = [];
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && !fieldStarted && field === '') {
      inQuotes = true;
      fieldStarted = true;
    } else if (ch === ',') {
      endField();
    } else if (ch === '\r') {
      if (src[i + 1] === '\n') i++;
      endRecord();
    } else if (ch === '\n') {
      endRecord();
    } else {
      field += ch;
      fieldStarted = true;
    }
  }
  if (inQuotes) throw new Error('Unterminated quoted field in CSV');
  if (field !== '' || record.length > 0) endRecord();
  return records;
}

/**
 * Parse CSV with a header row into objects keyed by normalised header
 * (trimmed, lower-cased, spaces → underscores). Returns the 1-based line number of each record
 * (header = row 1) so validation errors can point at the spreadsheet row.
 */
export function parseCsvObjects(text: string): { headers: string[]; rows: Array<{ row: number; values: Record<string, string> }> } {
  const records = parseCsv(text);
  if (records.length === 0) return { headers: [], rows: [] };
  const headers = records[0]!.map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const rows = records.slice(1).map((r, i) => {
    const values: Record<string, string> = {};
    headers.forEach((h, idx) => {
      values[h] = (r[idx] ?? '').trim();
    });
    return { row: i + 2, values };
  });
  return { headers, rows };
}
