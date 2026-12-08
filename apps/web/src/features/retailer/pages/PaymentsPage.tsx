import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Chip, FormControlLabel, IconButton, Switch, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import QrCode2OutlinedIcon from '@mui/icons-material/QrCode2Outlined';
import { useTranslation } from 'react-i18next';
import { formatINR } from '@santhe/shared';
import { errorMessage } from '@/shared/api/baseApi';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useToast } from '@/shared/components/Toast';
import { useRetailerDeleteQrMutation, useRetailerPaymentsQuery, useRetailerQrsQuery, useRetailerToggleQrMutation } from '../api';
import { PaymentConfirmDialog } from '../components/PaymentConfirmDialog';
import { QrDialog } from '../components/QrDialog';
import { useCurrentShop } from '../hooks/useCurrentShop';
import type { MerchantQrRowDTO, PaymentRowDTO } from '../types';

export function PaymentsPage() {
  const { t, i18n } = useTranslation('retailer');
  const toast = useToast();
  const { shopId } = useCurrentShop();
  const qrs = useRetailerQrsQuery(shopId);
  const [page, setPage] = useState({ page: 1, pageSize: 20 });
  const payments = useRetailerPaymentsQuery({ shopId, ...page }, { pollingInterval: 30_000 });
  const [toggle] = useRetailerToggleQrMutation();
  const [remove, removeState] = useRetailerDeleteQrMutation();
  const [addOpen, setAddOpen] = useState(false);
  const [toDelete, setToDelete] = useState<MerchantQrRowDTO | null>(null);
  const [confirming, setConfirming] = useState<PaymentRowDTO | null>(null);

  const onToggle = async (qr: MerchantQrRowDTO, isActive: boolean) => {
    try {
      await toggle({ shopId, qrId: qr.id, isActive }).unwrap();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const onDelete = async () => {
    if (!toDelete) return;
    try {
      await remove({ shopId, qrId: toDelete.id }).unwrap();
      toast(t('qr.deleted'), 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setToDelete(null);
    }
  };

  const time = (iso: string) => new Date(iso).toLocaleString(i18n.language === 'kn' ? 'kn-IN' : 'en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const hasUsable = qrs.data?.some((q) => q.inUseAtCheckout);

  const columns: Column<PaymentRowDTO>[] = [
    {
      key: 'order',
      header: t('payments.order'),
      render: (p) => (
        <Box>
          <Typography variant="body2" fontWeight={600}>
            {p.orderNumber}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {p.customerName} · {time(p.placedAt)}
          </Typography>
        </Box>
      ),
    },
    {
      key: 'amount',
      header: t('payments.amount'),
      align: 'right',
      render: (p) => (
        <Box>
          <Typography variant="body2" fontWeight={700}>
            {formatINR(p.amountPaise)}
          </Typography>
          {p.receivedPaise > 0 && (
            <Typography variant="caption" color="text.secondary">
              {t('payments.received', { amount: formatINR(p.receivedPaise) })}
            </Typography>
          )}
        </Box>
      ),
    },
    { key: 'ref', header: t('payments.reference'), render: (p) => p.customerReference ?? '—', hideOnMobile: true },
    { key: 'status', header: t('payments.status'), render: (p) => <StatusChip status={p.paymentStatus} /> },
    {
      key: 'action',
      header: '',
      align: 'right',
      render: (p) => (
        <Button size="small" variant="contained" color="secondary" onClick={(e) => { e.stopPropagation(); setConfirming(p); }}>
          {t('payments.confirm')}
        </Button>
      ),
    },
  ];

  return (
    <Box>
      <PageHeader
        title={t('qr.title')}
        subtitle={t('qr.subtitle')}
        actions={
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setAddOpen(true)}>
            {t('qr.add')}
          </Button>
        }
      />
      {qrs.isLoading && <LoadingSkeleton variant="list" count={2} />}
      {qrs.error && <ErrorState error={qrs.error} onRetry={() => void qrs.refetch()} />}
      {qrs.data && qrs.data.length === 0 && (
        <Card>
          <EmptyState icon={<QrCode2OutlinedIcon fontSize="inherit" />} title={t('qr.empty')} body={t('qr.emptyBody')} />
        </Card>
      )}
      {qrs.data && qrs.data.length > 0 && !hasUsable && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {t('qr.notActiveNote')}
        </Alert>
      )}
      <Box className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {qrs.data?.map((qr) => (
          <Card key={qr.id}>
            <CardContent sx={{ display: 'flex', gap: 2 }}>
              <Box component="img" src={qr.qrImageUrl} alt={t('qr.imageAlt', { name: qr.merchantName })} sx={{ width: 96, height: 96, objectFit: 'contain', borderRadius: 1, border: 1, borderColor: 'divider', bgcolor: '#fff', flexShrink: 0 }} />
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography fontWeight={700} sx={{ wordBreak: 'break-word' }}>
                  {qr.merchantName}
                </Typography>
                <Typography variant="caption" color="text.secondary" component="div" sx={{ wordBreak: 'break-all' }}>
                  {t(`providers.${qr.provider}`)}
                  {qr.upiId ? ` · ${qr.upiId}` : ''}
                </Typography>
                <Box className="mt-1 flex flex-wrap gap-1">
                  <StatusChip status={qr.ownershipStatus} />
                  {qr.inUseAtCheckout && <Chip size="small" color="success" label={t('qr.inUse')} />}
                </Box>
                {qr.ownershipStatus === 'PENDING' && (
                  <Typography variant="caption" color="warning.main" component="div" sx={{ mt: 0.5 }}>
                    {t('qr.pending')}
                  </Typography>
                )}
                {qr.ownershipStatus === 'REJECTED' && (
                  <Typography variant="caption" color="error" component="div" sx={{ mt: 0.5 }}>
                    {t('qr.rejected')}
                  </Typography>
                )}
                <Box className="mt-1 flex items-center justify-between">
                  <FormControlLabel control={<Switch size="small" checked={qr.isActive} onChange={(e) => void onToggle(qr, e.target.checked)} />} label={<Typography variant="caption">{t('qr.active')}</Typography>} />
                  <Tooltip title={t('qr.delete')}>
                    <IconButton aria-label={t('qr.delete')} onClick={() => setToDelete(qr)}>
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Box>
              </Box>
            </CardContent>
          </Card>
        ))}
      </Box>

      <Box sx={{ mt: 4 }}>
        <PageHeader title={t('payments.title')} subtitle={t('payments.subtitle')} />
        <DataTable
          columns={columns}
          rows={payments.data?.data}
          rowKey={(p) => p.orderId}
          loading={payments.isFetching}
          error={payments.error}
          onRetry={() => void payments.refetch()}
          meta={payments.data?.meta}
          onPageChange={(p, s) => setPage({ page: p, pageSize: s })}
          emptyTitle={t('payments.empty')}
          emptyBody={t('payments.emptyBody')}
        />
      </Box>

      <QrDialog shopId={shopId} open={addOpen} onClose={() => setAddOpen(false)} />
      <ConfirmationDialog
        open={!!toDelete}
        title={t('qr.deleteTitle')}
        body={t('qr.deleteBody')}
        destructive
        confirmLabel={t('qr.delete')}
        loading={removeState.isLoading}
        onClose={() => setToDelete(null)}
        onConfirm={() => void onDelete()}
      />
      {confirming && (
        <PaymentConfirmDialog
          open={!!confirming}
          onClose={() => setConfirming(null)}
          orderId={confirming.orderId}
          orderNumber={confirming.orderNumber}
          amountPaise={confirming.amountPaise}
          receivedPaise={confirming.receivedPaise}
          customerReference={confirming.customerReference}
        />
      )}
    </Box>
  );
}
