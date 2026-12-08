import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, TextField, Typography } from '@mui/material';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { qs } from '../api';
import { downloadFromApi } from '../download';
import { useCurrentShop } from '../hooks/useCurrentShop';
import { dateInputValue, rangeToApi } from '../utils';

export function ReportsPage() {
  const { t } = useTranslation('retailer');
  const toast = useToast();
  const { shopId } = useCurrentShop();
  const today = new Date();
  const [range, setRange] = useState({ from: dateInputValue(new Date(today.getTime() - 29 * 86_400_000)), to: dateInputValue(today) });
  const [busy, setBusy] = useState<'sales' | 'inventory' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const invalid = !range.from || !range.to || range.from > range.to;

  const run = async (kind: 'sales' | 'inventory') => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'sales') await downloadFromApi(`/retailer/shops/${shopId}/reports/sales.csv${qs(rangeToApi(range.from, range.to))}`, `sales-${range.from}-to-${range.to}.csv`);
      else await downloadFromApi(`/retailer/shops/${shopId}/inventory/export.csv`, 'inventory.csv');
      toast(t('reports.done'), 'success');
    } catch (e) {
      setError(e instanceof Error ? e.message : t('reports.failed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Box>
      <PageHeader title={t('reports.title')} subtitle={t('reports.subtitle')} />
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      <Box className="grid gap-3 md:grid-cols-2">
        <Card>
          <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography variant="h4">{t('reports.sales')}</Typography>
            <Typography variant="body2" color="text.secondary">
              {t('reports.salesBody')}
            </Typography>
            <Box className="grid grid-cols-2 gap-2">
              <TextField type="date" size="small" label={t('common.from')} value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} slotProps={{ inputLabel: { shrink: true } }} />
              <TextField type="date" size="small" label={t('common.to')} value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} slotProps={{ inputLabel: { shrink: true } }} error={invalid} helperText={invalid ? t('reports.invalidRange') : ' '} />
            </Box>
            <Button variant="contained" startIcon={<FileDownloadOutlinedIcon />} disabled={invalid || busy !== null} onClick={() => void run('sales')} sx={{ alignSelf: 'flex-start' }}>
              {busy === 'sales' ? t('reports.downloading') : t('reports.download')}
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography variant="h4">{t('reports.inventory')}</Typography>
            <Typography variant="body2" color="text.secondary">
              {t('reports.inventoryBody')}
            </Typography>
            <Button variant="outlined" startIcon={<FileDownloadOutlinedIcon />} disabled={busy !== null} onClick={() => void run('inventory')} sx={{ alignSelf: 'flex-start' }}>
              {busy === 'inventory' ? t('reports.downloading') : t('reports.download')}
            </Button>
          </CardContent>
        </Card>
      </Box>
    </Box>
  );
}
