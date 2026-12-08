import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Drawer,
  IconButton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import { useTranslation } from 'react-i18next';
import { DashboardCard } from '@/shared/components/DashboardCard';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useToast } from '@/shared/components/Toast';
import { errorMessage } from '@/shared/api/baseApi';
import {
  useCoreGenerateSettlementsMutation,
  useCorePaySettlementMutation,
  useCoreSettlementQuery,
  useCoreSettlementStatusMutation,
  useCoreSettlementsQuery,
  type SettlementRow,
} from '../api/coreApi';
import { useListParams } from '../hooks/useListParams';
import { DateRangeBar } from '../components/core/DateRangeBar';
import { FilterSelect, SearchBox } from '../components/core/Filters';
import { SimpleTable } from '../components/core/Charts';
import { fmtBps, fmtDate, fmtDateTime, formatINR, istDateInput } from '../utils/format';
import { istMidnight, lastWeekPeriod } from '../components/core/helpers';

const STATUSES = ['PENDING', 'PROCESSING', 'ON_HOLD', 'PAID'] as const;

function GenerateDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('admin');
  const toast = useToast();
  const def = lastWeekPeriod();
  const [start, setStart] = useState(def.start);
  const [end, setEnd] = useState(def.end);
  const [generate, { isLoading }] = useCoreGenerateSettlementsMutation();
  const invalid = !start || !end || start >= end || end > istDateInput();
  const submit = async () => {
    try {
      const r = await generate({ periodStart: istMidnight(start), periodEnd: istMidnight(end) }).unwrap();
      toast(t('settlements.generated', { count: r.created }), r.created ? 'success' : 'info');
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  return (
    <Dialog open onClose={isLoading ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby="gen-settlements">
      <DialogTitle id="gen-settlements">{t('settlements.generateTitle')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            {t('settlements.generateBody')}
          </Typography>
          <TextField type="date" label={t('settlements.periodStart')} value={start} onChange={(e) => setStart(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField
            type="date"
            label={t('settlements.periodEnd')}
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
            helperText={t('settlements.periodEndHint')}
            error={!!start && !!end && start >= end}
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" disabled={invalid || isLoading} onClick={() => void submit()}>
          {isLoading ? t('common.saving') : t('settlements.generate')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function PayDialog({ row, onClose }: { row: SettlementRow; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const toast = useToast();
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [pay, { isLoading }] = useCorePaySettlementMutation();
  const submit = async () => {
    try {
      await pay({ id: row.id, reference: reference.trim(), note: note.trim() || undefined }).unwrap();
      toast(t('settlements.paid'), 'success');
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  return (
    <Dialog open onClose={isLoading ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby="pay-settlement">
      <DialogTitle id="pay-settlement">{t('settlements.payTitle')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Alert severity="warning">{t('settlements.payWarning', { amount: formatINR(row.netPaise), shop: row.shopName })}</Alert>
          <TextField label={t('settlements.reference')} value={reference} onChange={(e) => setReference(e.target.value)} autoFocus helperText={t('settlements.referenceHint')} inputProps={{ maxLength: 60 }} />
          <TextField label={t('settlements.note')} value={note} onChange={(e) => setNote(e.target.value)} multiline minRows={2} inputProps={{ maxLength: 300 }} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" disabled={reference.trim().length < 4 || isLoading} onClick={() => void submit()}>
          {isLoading ? t('common.saving') : t('settlements.markPaid')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function SettlementDrawer({ id, onClose }: { id: string | undefined; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const { data, isLoading, error, refetch } = useCoreSettlementQuery(id!, { skip: !id });
  return (
    <Drawer anchor="right" open={!!id} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 520 } } } }}>
      <Box sx={{ p: 2 }}>
        <Box className="mb-2 flex items-center justify-between">
          <Typography variant="h4" component="h2">
            {data?.shop.name ?? t('settlements.detail')}
          </Typography>
          <IconButton onClick={onClose} aria-label={t('common.cancel')}>
            <CloseIcon />
          </IconButton>
        </Box>
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading || !data ? (
          <LoadingSkeleton variant="detail" />
        ) : (
          <Stack spacing={1.5}>
            <Box className="flex flex-wrap items-center gap-2">
              <StatusChip status={data.status} />
              <Typography variant="body2" color="text.secondary">
                {fmtDate(data.periodStart)} – {fmtDate(new Date(new Date(data.periodEnd).getTime() - 1).toISOString())}
              </Typography>
            </Box>
            <SimpleTable
              head={['', t('settlements.amount')]}
              rows={[
                [t('settlements.gross'), formatINR(data.grossPaise)],
                [t('settlements.commission'), `− ${formatINR(data.commissionPaise)}`],
                [t('settlements.adjustments'), formatINR(data.adjustmentsPaise)],
                [<strong key="n">{t('settlements.net')}</strong>, <strong key="v">{formatINR(data.netPaise)}</strong>],
              ]}
            />
            <Typography variant="body2">
              {t('settlements.bank')}: {data.shop.bank.holder ?? '–'} · {data.shop.bank.accountMasked ?? '–'} · {data.shop.bank.ifsc ?? '–'}
            </Typography>
            {data.reference && (
              <Typography variant="body2">
                {t('settlements.reference')}: {data.reference} · {fmtDateTime(data.paidAt)}
              </Typography>
            )}
            <Typography variant="h6" component="h3">
              {t('settlements.orders', { count: data.commissions.length })}
            </Typography>
            <SimpleTable
              head={[t('settlements.order'), t('settlements.delivered'), t('settlements.base'), t('settlements.rate'), t('settlements.commission')]}
              rows={data.commissions.map((c) => [c.orderNumber, fmtDate(c.deliveredAt), formatINR(c.basePaise), fmtBps(c.rateBps), formatINR(c.amountPaise)])}
            />
          </Stack>
        )}
      </Box>
    </Drawer>
  );
}

export default function SettlementsPage() {
  const { t } = useTranslation('admin');
  const toast = useToast();
  const lp = useListParams();
  const { data, isLoading, isFetching, error, refetch } = useCoreSettlementsQuery(lp.query(['q', 'status', 'shopId', 'from', 'to']));
  const [generating, setGenerating] = useState(false);
  const [paying, setPaying] = useState<SettlementRow | null>(null);
  const [statusChange, setStatusChange] = useState<{ row: SettlementRow; to: 'ON_HOLD' | 'PENDING' } | null>(null);
  const [setStatus, statusState] = useCoreSettlementStatusMutation();
  const sum = (s: string) => data?.summary.find((x) => x.status === s);

  const columns: Column<SettlementRow>[] = [
    {
      key: 'shop',
      header: t('settlements.shop'),
      render: (s) => (
        <Box>
          <Typography variant="body2" fontWeight={600}>
            {s.shopName}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {s.shopCode}
          </Typography>
        </Box>
      ),
    },
    {
      key: 'period',
      header: t('settlements.period'),
      render: (s) => `${fmtDate(s.periodStart)} – ${fmtDate(new Date(new Date(s.periodEnd).getTime() - 1).toISOString())}`,
    },
    { key: 'orders', header: t('settlements.ordersCol'), align: 'right', hideOnMobile: true, render: (s) => s.orderCount },
    { key: 'gross', header: t('settlements.gross'), align: 'right', hideOnMobile: true, render: (s) => formatINR(s.grossPaise) },
    { key: 'commission', header: t('settlements.commission'), align: 'right', hideOnMobile: true, render: (s) => formatINR(s.commissionPaise) },
    { key: 'net', header: t('settlements.net'), align: 'right', render: (s) => <strong>{formatINR(s.netPaise)}</strong> },
    { key: 'status', header: t('core.status'), render: (s) => <StatusChip status={s.status} /> },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      render: (s) =>
        s.status === 'PAID' ? (
          <Typography variant="caption" color="text.secondary">
            {s.reference} · {fmtDate(s.paidAt)}
          </Typography>
        ) : (
          <Box className="flex flex-wrap justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            <Button size="small" variant="contained" onClick={() => setPaying(s)}>
              {t('settlements.markPaid')}
            </Button>
            {s.status === 'ON_HOLD' ? (
              <Button size="small" onClick={() => setStatusChange({ row: s, to: 'PENDING' })}>
                {t('settlements.release')}
              </Button>
            ) : (
              <Button size="small" color="warning" onClick={() => setStatusChange({ row: s, to: 'ON_HOLD' })}>
                {t('settlements.hold')}
              </Button>
            )}
          </Box>
        ),
    },
  ];

  return (
    <Box>
      <PageHeader
        title={t('nav.settlements')}
        subtitle={t('settlements.subtitle')}
        actions={
          <Button variant="contained" startIcon={<PlaylistAddIcon />} onClick={() => setGenerating(true)}>
            {t('settlements.generate')}
          </Button>
        }
      />
      <Box className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {STATUSES.map((s) => (
          <DashboardCard
            key={s}
            label={t(`status.${s}`, { ns: 'common' })}
            value={formatINR(sum(s)?.netPaise ?? 0)}
            hint={t('settlements.countHint', { count: sum(s)?.count ?? 0 })}
            loading={isLoading}
            tone={s === 'ON_HOLD' && (sum(s)?.count ?? 0) > 0 ? 'warning' : s === 'PAID' ? 'success' : 'default'}
            onClick={() => lp.set({ status: s })}
          />
        ))}
      </Box>
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(s) => s.id}
        loading={isLoading || isFetching}
        error={error}
        onRetry={() => void refetch()}
        meta={data?.meta}
        onPageChange={lp.setPage}
        onRowClick={(s) => lp.set({ settlement: s.id }, { resetPage: false, replace: false })}
        emptyTitle={t('settlements.empty')}
        emptyBody={t('settlements.emptyBody')}
        toolbar={
          <Box className="flex w-full flex-col gap-2">
            <Box className="flex flex-wrap items-center gap-2">
              <SearchBox placeholder={t('settlements.search')} />
              <FilterSelect label={t('core.status')} param="status" options={STATUSES.map((s) => ({ value: s, label: t(`status.${s}`, { ns: 'common' }) }))} />
            </Box>
            <DateRangeBar optional />
          </Box>
        }
      />
      {generating && <GenerateDialog onClose={() => setGenerating(false)} />}
      {paying && <PayDialog row={paying} onClose={() => setPaying(null)} />}
      <ConfirmationDialog
        open={!!statusChange}
        title={statusChange?.to === 'ON_HOLD' ? t('settlements.holdTitle') : t('settlements.releaseTitle')}
        body={statusChange ? `${statusChange.row.shopName} · ${formatINR(statusChange.row.netPaise)}` : undefined}
        destructive={statusChange?.to === 'ON_HOLD'}
        confirmLabel={statusChange?.to === 'ON_HOLD' ? t('settlements.hold') : t('settlements.release')}
        requireReason={{ label: t('common.reason'), minLength: 5 }}
        loading={statusState.isLoading}
        onClose={() => setStatusChange(null)}
        onConfirm={(reason) => {
          if (!statusChange) return;
          setStatus({ id: statusChange.row.id, status: statusChange.to, reason: reason! })
            .unwrap()
            .then(() => {
              toast(t('common.saved'), 'success');
              setStatusChange(null);
            })
            .catch((e: unknown) => toast(errorMessage(e), 'error'));
        }}
      />
      <SettlementDrawer id={lp.get('settlement')} onClose={() => lp.set({ settlement: undefined }, { resetPage: false, replace: false })} />
    </Box>
  );
}
