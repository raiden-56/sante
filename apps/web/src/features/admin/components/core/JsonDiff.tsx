import { Box, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';

export interface DiffEntry {
  key: string;
  before: unknown;
  after: unknown;
  changed: boolean;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Top-level comparison of an audit row's before/after. Non-object values are shown under the key "value".
 * Keys are listed in first-seen order (before, then new keys from after).
 */
export function diffEntries(before: unknown, after: unknown): DiffEntry[] {
  const b = isPlainObject(before) ? before : before === null || before === undefined ? {} : { value: before };
  const a = isPlainObject(after) ? after : after === null || after === undefined ? {} : { value: after };
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  return keys.map((key) => ({ key, before: b[key], after: a[key], changed: JSON.stringify(b[key]) !== JSON.stringify(a[key]) }));
}

export const showValue = (v: unknown): string => {
  if (v === undefined) return '–';
  if (v === null) return 'null';
  if (typeof v === 'string') return v;
  return JSON.stringify(v, null, 1);
};

/** Before/after table; changed fields are emphasised (weight + marker, not colour alone). */
export function JsonDiff({ before, after }: { before: unknown; after: unknown }) {
  const { t } = useTranslation('admin');
  const rows = diffEntries(before, after);
  if (!rows.length) {
    return (
      <Typography variant="body2" color="text.secondary">
        {t('audit.noChanges')}
      </Typography>
    );
  }
  const cell = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12, whiteSpace: 'pre-wrap' as const, wordBreak: 'break-word' as const, verticalAlign: 'top' };
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <Table size="small" aria-label={t('audit.diff')}>
        <TableHead>
          <TableRow>
            <TableCell>{t('audit.field')}</TableCell>
            <TableCell>{t('audit.before')}</TableCell>
            <TableCell>{t('audit.after')}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.key} sx={r.changed ? { bgcolor: 'action.hover' } : undefined}>
              <TableCell sx={{ ...cell, fontWeight: r.changed ? 700 : 400 }}>
                {r.changed ? '• ' : ''}
                {r.key}
              </TableCell>
              <TableCell sx={{ ...cell, color: 'text.secondary' }}>{showValue(r.before)}</TableCell>
              <TableCell sx={{ ...cell, fontWeight: r.changed ? 600 : 400 }}>{showValue(r.after)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}
