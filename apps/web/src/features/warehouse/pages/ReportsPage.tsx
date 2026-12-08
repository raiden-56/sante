import { useState } from 'react';
import { Box, Button, Card, CardContent, TextField, Typography } from '@mui/material';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import { useTranslation } from 'react-i18next';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useToast } from '@/shared/components/Toast';
import { useWhStaffQuery } from '../api';
import type { StaffMember } from '../types';
import { useWarehouse } from '../WarehouseLayout';
import { downloadFile, fmtDate, isoDay, istStart } from '../utils';

const DAY = 86_400_000;

function ReportCard({
  title,
  body,
  range,
  maxDays,
  onDownload,
}: {
  title: string;
  body: string;
  range?: boolean;
  maxDays?: number;
  onDownload: (from?: string, to?: string) => Promise<void>;
}) {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const [from, setFrom] = useState(isoDay(new Date(Date.now() - 6 * DAY)));
  const [to, setTo] = useState(isoDay());
  const [busy, setBusy] = useState(false);
  const days = Math.round((new Date(to).getTime() - new Date(from).getTime()) / DAY) + 1;
  const tooLong = !!maxDays && days > maxDays;
  const badRange = range && (days < 1 || tooLong);

  const run = async () => {
    setBusy(true);
    try {
      // `to` is exclusive on the server, so send the start of the day after the chosen end date.
      await onDownload(range ? istStart(from) : undefined, range ? new Date(new Date(istStart(to)).getTime() + DAY).toISOString() : undefined);
      toast(t('reports.downloaded'), 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent className="flex h-full flex-col gap-2">
        <Typography variant="h4">{title}</Typography>
        <Typography variant="body2" color="text.secondary">
          {body}
        </Typography>
        {range && (
          <Box className="grid grid-cols-2 gap-2">
            <TextField size="small" type="date" label={t('common.from')} value={from} onChange={(e) => setFrom(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
            <TextField size="small" type="date" label={t('common.to')} value={to} onChange={(e) => setTo(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
          </Box>
        )}
        {tooLong && (
          <Typography variant="caption" color="error">
            {t('reports.rangeTooLong')}
          </Typography>
        )}
        <Box sx={{ mt: 'auto' }}>
          <Button variant="contained" startIcon={<DownloadOutlinedIcon />} disabled={busy || badRange} onClick={() => void run()}>
            {t('reports.download')}
          </Button>
        </Box>
      </CardContent>
    </Card>
  );
}

export function ReportsPage() {
  const { t, i18n } = useTranslation('warehouse');
  const { warehouseId, warehouse } = useWarehouse();
  const { data: staff, isLoading, error, refetch } = useWhStaffQuery({ warehouseId });
  const base = `/warehouses/${warehouseId}/reports`;
  const qs = (from?: string, to?: string) => (from && to ? `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}` : '');

  const columns: Column<StaffMember>[] = [
    { key: 'name', header: t('reports.name'), render: (s) => <Typography variant="body2" fontWeight={600}>{s.fullName}</Typography> },
    { key: 'position', header: t('reports.position'), render: (s) => s.position },
    { key: 'phone', header: t('suppliers.phone'), render: (s) => s.phone ?? s.email ?? '—' },
    { key: 'status', header: t('common.status'), render: (s) => <StatusChip status={s.isActive ? 'ACTIVE' : 'SUSPENDED'} /> },
    { key: 'login', header: t('reports.lastLogin'), render: (s) => fmtDate(s.lastLoginAt, i18n.language, true), hideOnMobile: true },
  ];

  return (
    <Box>
      <PageHeader title={t('reports.title')} subtitle={t('reports.subtitle')} />
      <Box className="grid gap-3 md:grid-cols-3">
        <ReportCard title={t('reports.stock')} body={t('reports.stockBody')} onDownload={() => downloadFile(`${base}/stock.csv`, `${warehouse.code}-stock.csv`)} />
        <ReportCard
          title={t('reports.movements')}
          body={t('reports.movementsBody')}
          range
          maxDays={92}
          onDownload={(f, to) => downloadFile(`${base}/movements.csv${qs(f, to)}`, `${warehouse.code}-movements.csv`)}
        />
        <ReportCard title={t('reports.orders')} body={t('reports.ordersBody')} range maxDays={366} onDownload={(f, to) => downloadFile(`${base}/orders.csv${qs(f, to)}`, `${warehouse.code}-orders.csv`)} />
      </Box>
      <Typography variant="h4" sx={{ mt: 4, mb: 1 }}>
        {t('reports.staff')}
      </Typography>
      <DataTable columns={columns} rows={staff} rowKey={(s) => s.id} loading={isLoading} error={error} onRetry={() => void refetch()} emptyTitle={t('reports.staffEmpty')} />
    </Box>
  );
}
