import { useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '@/shared/api/baseApi';
import { useRetailerImportCsvMutation } from '../api';
import type { ImportResultDTO } from '../types';

/** CSV import: read the file in the browser, send its text, show the per-row outcome. */
export function CsvImportDialog({ shopId, open, onClose }: { shopId: string; open: boolean; onClose: () => void }) {
  const { t } = useTranslation('retailer');
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResultDTO | null>(null);
  const [run, { isLoading, error, reset }] = useRetailerImportCsvMutation();

  const close = () => {
    setFile(null);
    setResult(null);
    setReadError(null);
    reset();
    onClose();
  };

  const pick = async (f: File | undefined) => {
    setResult(null);
    setReadError(null);
    reset();
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) {
      setReadError(t('import.tooLarge'));
      return;
    }
    try {
      setFile({ name: f.name, text: await f.text() });
    } catch {
      setReadError(t('import.readFailed'));
    } finally {
      if (input.current) input.current.value = '';
    }
  };

  const submit = async () => {
    if (!file) return;
    try {
      setResult(await run({ shopId, csv: file.text }).unwrap());
    } catch {
      /* inline */
    }
  };

  const errorsFirst = result ? [...result.results].sort((a, b) => (a.status === b.status ? a.row - b.row : a.status === 'error' ? -1 : 1)) : [];

  return (
    <Dialog open={open} onClose={isLoading ? undefined : close} fullWidth maxWidth="sm">
      <DialogTitle>{t('import.title')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Typography variant="body2" color="text.secondary">
          {t('import.help')}
        </Typography>
        <Box component="code" sx={{ p: 1.5, borderRadius: 1, bgcolor: 'action.hover', fontSize: 13, overflowX: 'auto', whiteSpace: 'pre' }}>
          {'sku,price,discount_pct,stock,listed\nTOOR-1KG,165,5,40,yes'}
        </Box>
        <Box className="flex flex-wrap items-center gap-2">
          <Button variant="outlined" startIcon={<UploadFileIcon />} onClick={() => input.current?.click()} disabled={isLoading}>
            {t('import.choose')}
          </Button>
          {file && <Typography variant="body2">{t('import.selected', { name: file.name })}</Typography>}
        </Box>
        <input ref={input} type="file" hidden accept=".csv,text/csv" onChange={(e) => void pick(e.target.files?.[0])} />
        {readError && <Alert severity="error">{readError}</Alert>}
        {error && <Alert severity="error">{errorMessage(error)}</Alert>}
        {result && (
          <>
            <Alert severity={result.errors ? 'warning' : 'success'}>{t('import.summary', { updated: result.updated, unchanged: result.unchanged, errors: result.errors })}</Alert>
            <TableContainer sx={{ maxHeight: 320 }}>
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    <TableCell>{t('import.row')}</TableCell>
                    <TableCell>{t('import.sku')}</TableCell>
                    <TableCell>{t('import.result')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {errorsFirst.map((r) => (
                    <TableRow key={`${r.row}-${r.sku}`} sx={r.status === 'error' ? { bgcolor: 'rgba(179,38,30,0.06)' } : undefined}>
                      <TableCell>{r.row}</TableCell>
                      <TableCell sx={{ wordBreak: 'break-all' }}>{r.sku || '—'}</TableCell>
                      <TableCell>
                        <Chip size="small" variant="outlined" color={r.status === 'error' ? 'error' : 'success'} label={r.status === 'error' ? t('import.error') : t('import.ok')} sx={{ mr: 1 }} />
                        <Typography variant="caption">{r.message}</Typography>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={close} disabled={isLoading}>
          {result ? t('common.close') : t('common.cancel')}
        </Button>
        {!result && (
          <Button variant="contained" onClick={() => void submit()} disabled={!file || isLoading}>
            {isLoading ? t('import.running') : t('import.run')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
