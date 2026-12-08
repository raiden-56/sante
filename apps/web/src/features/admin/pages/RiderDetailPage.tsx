import { useState } from 'react';
import { useParams, Link as RouterLink } from 'react-router-dom';
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, InputAdornment, Link, Stack, TextField, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useTranslation } from 'react-i18next';
import { DashboardCard } from '@/shared/components/DashboardCard';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useToast } from '@/shared/components/Toast';
import { errorCode, errorDetails, errorMessage } from '@/shared/api/baseApi';
import { useOpsCashDepositMutation, useOpsRiderDecisionMutation, useOpsRiderQuery, type RiderDetail, type RiderDocument } from '../api/opsApi';
import { fmtDateTime, formatINR } from '../utils/format';
import { DecisionActions, InfoRow, MediaGrid, SectionCard, useRun } from '../components/ops/ui';
import { asArray, rupeesToPaiseOrNull } from '../components/ops/opsUtils';

function CashDepositDialog({ rider, open, onClose }: { rider: RiderDetail; open: boolean; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const toast = useToast();
  const [deposit, { isLoading }] = useOpsCashDepositMutation();
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const paise = rupeesToPaiseOrNull(amount);
  const tooMuch = paise !== null && paise > rider.cashInHandPaise;
  const invalid = !paise || paise <= 0 || tooMuch || reference.trim().length < 3;

  const submit = async () => {
    setProblem(null);
    try {
      const r = await deposit({ userId: rider.userId, amountPaise: paise!, reference: reference.trim() }).unwrap();
      toast(t('riders.depositRecorded', { left: formatINR(r.cashInHandPaise) }), 'success');
      setAmount('');
      setReference('');
      onClose();
    } catch (e) {
      if (errorCode(e) === 'EXCEEDS_CASH_IN_HAND') {
        const held = errorDetails<{ cashInHandPaise?: number }>(e)?.cashInHandPaise ?? rider.cashInHandPaise;
        setProblem(t('riders.exceedsCash', { amount: formatINR(held) }));
      } else setProblem(errorMessage(e));
    }
  };

  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('riders.depositTitle')}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {t('riders.depositHelp', { amount: formatINR(rider.cashInHandPaise) })}
        </Typography>
        <Stack spacing={2}>
          {problem && <Alert severity="error">{problem}</Alert>}
          <TextField
            label={t('riders.depositAmount')}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            inputMode="decimal"
            error={tooMuch}
            helperText={tooMuch ? t('riders.exceedsCash', { amount: formatINR(rider.cashInHandPaise) }) : ' '}
            slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> } }}
          />
          <TextField label={t('riders.depositReference')} value={reference} onChange={(e) => setReference(e.target.value)} helperText={t('riders.depositReferenceHint')} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" disabled={invalid || isLoading} onClick={() => void submit()}>
          {isLoading ? t('common.saving') : t('riders.recordDeposit')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default function RiderDetailPage() {
  const { userId = '' } = useParams();
  const { t } = useTranslation('admin');
  const { data: r, isLoading, error, refetch } = useOpsRiderQuery(userId);
  const [decide, { isLoading: deciding }] = useOpsRiderDecisionMutation();
  const [depositOpen, setDepositOpen] = useState(false);
  const run = useRun();

  if (isLoading) return <LoadingSkeleton variant="detail" />;
  if (error || !r) return <ErrorState error={error} onRetry={refetch} />;
  const docs = asArray<RiderDocument>(r.documents);

  const assignmentCols: Column<RiderDetail['assignments'][number]>[] = [
    { key: 'order', header: t('riders.order'), render: (a) => <RouterLink to={`/admin/orders?order=${a.order.id}`}>{a.order.orderNumber}</RouterLink> },
    { key: 'status', header: t('common.status'), render: (a) => <StatusChip status={a.status} /> },
    { key: 'amount', header: t('riders.orderTotal'), render: (a) => `${formatINR(a.order.totalPaise)} · ${a.order.paymentType === 'COD' ? 'COD' : 'UPI'}`, hideOnMobile: true },
    { key: 'offered', header: t('riders.offeredAt'), render: (a) => fmtDateTime(a.offeredAt), hideOnMobile: true },
    { key: 'delivered', header: t('riders.deliveredAt'), render: (a) => (a.deliveredAt ? fmtDateTime(a.deliveredAt) : a.rejectReason ?? '–') },
  ];

  return (
    <Box>
      <Button component={RouterLink} to="/admin/riders" startIcon={<ArrowBackIcon />} sx={{ mb: 1 }}>
        {t('nav.riders')}
      </Button>
      <PageHeader
        title={
          <Box className="flex flex-wrap items-center gap-2">
            {r.fullName}
            <StatusChip status={r.status} />
            <Chip size="small" variant="outlined" color={r.isOnline ? 'success' : 'default'} label={r.isOnline ? t('riders.onlineNow') : t('riders.offline')} />
          </Box>
        }
        subtitle={`${r.phone ?? ''} · ${t(`riders.vehicleTypes.${r.vehicleType}`)} ${r.vehicleNumber}`}
        actions={
          <>
            <DecisionActions status={r.status} name={r.fullName} loading={deciding} onDecide={(decision, reason) => run(() => decide({ userId, decision, reason }).unwrap(), t(`ops.decided.${decision}`))} />
            <Button variant="outlined" disabled={r.cashInHandPaise <= 0} onClick={() => setDepositOpen(true)}>
              {t('riders.recordDeposit')}
            </Button>
          </>
        }
      />
      {r.rejectionReason && r.status !== 'APPROVED' && (
        <Typography color="error" variant="body2" sx={{ mb: 2 }}>
          {t('ops.lastReason')}: {r.rejectionReason}
        </Typography>
      )}
      <Box className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <DashboardCard label={t('riders.cashInHand')} value={formatINR(r.cashInHandPaise)} tone={r.cashInHandPaise > 0 ? 'warning' : 'default'} />
        <DashboardCard label={t('riders.deliveries')} value={r.earnings.deliveries} />
        <DashboardCard label={t('riders.earned')} value={formatINR(r.earnings.totalPaise)} />
        <DashboardCard label={t('riders.unpaid')} value={formatINR(r.earnings.unpaidPaise)} />
      </Box>
      <Box className="grid gap-3 lg:grid-cols-2">
        <SectionCard title={t('riders.profile')}>
          <InfoRow label={t('riders.phone')}>{r.phone ?? '–'}</InfoRow>
          <InfoRow label={t('riders.email')}>{r.email ?? '–'}</InfoRow>
          <InfoRow label={t('riders.vehicle')}>
            {t(`riders.vehicleTypes.${r.vehicleType}`)} · {r.vehicleNumber}
          </InfoRow>
          <InfoRow label={t('riders.licence')}>{r.licenceNumber}</InfoRow>
          <InfoRow label={t('riders.homeZone')}>{r.homeZone?.name ?? t('common.none')}</InfoRow>
          <InfoRow label={t('riders.rating')}>{r.rating ? r.rating.toFixed(1) : '–'}</InfoRow>
          <InfoRow label={t('riders.lastSeen')}>{fmtDateTime(r.lastSeenAt)}</InfoRow>
          <InfoRow label={t('riders.lastLocation')}>
            {r.currentLat != null && r.currentLng != null ? (
              <Link href={`https://www.openstreetmap.org/?mlat=${r.currentLat}&mlon=${r.currentLng}#map=16/${r.currentLat}/${r.currentLng}`} target="_blank" rel="noopener noreferrer">
                {r.currentLat.toFixed(4)}, {r.currentLng.toFixed(4)}
              </Link>
            ) : (
              '–'
            )}
          </InfoRow>
          <InfoRow label={t('riders.applied')}>{fmtDateTime(r.createdAt)}</InfoRow>
        </SectionCard>
        <SectionCard title={t('riders.documents')}>
          <MediaGrid items={docs.map((d) => ({ url: d.url, label: t(`riders.docTypes.${d.type}`, { defaultValue: d.type }) }))} />
        </SectionCard>
        <Box className="lg:col-span-2">
          <SectionCard title={t('riders.recentAssignments')}>
            <DataTable columns={assignmentCols} rows={r.assignments} rowKey={(a) => a.id} emptyTitle={t('riders.noAssignments')} dense />
          </SectionCard>
        </Box>
        <Box className="lg:col-span-2">
          <SectionCard title={t('ops.history')}>
            {r.history.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                {t('ops.noHistory')}
              </Typography>
            ) : (
              r.history.map((h, i) => {
                const after = (h.after ?? {}) as { reason?: string; amountPaise?: number; reference?: string };
                return (
                  <InfoRow key={i} label={fmtDateTime(h.at)}>
                    <strong>{h.action.replace(/_/g, ' ').toLowerCase()}</strong> · {h.actorName ?? t('ops.system')}
                    {(after.reason || after.amountPaise) && (
                      <Typography variant="caption" display="block" color="text.secondary">
                        {after.reason ?? `${formatINR(after.amountPaise ?? 0)} · ${after.reference ?? ''}`}
                      </Typography>
                    )}
                  </InfoRow>
                );
              })
            )}
          </SectionCard>
        </Box>
      </Box>
      <CashDepositDialog rider={r} open={depositOpen} onClose={() => setDepositOpen(false)} />
    </Box>
  );
}
