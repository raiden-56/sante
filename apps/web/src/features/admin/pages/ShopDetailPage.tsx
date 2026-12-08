import { useState } from 'react';
import { useParams, Link as RouterLink } from 'react-router-dom';
import {
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useTranslation } from 'react-i18next';
import { DashboardCard } from '@/shared/components/DashboardCard';
import { ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useOpsShopCommissionMutation, useOpsShopDecisionMutation, useOpsShopQuery, type Licence } from '../api/opsApi';
import { fmtBps, fmtDate, fmtDateTime, formatINR } from '../utils/format';
import { DecisionActions, InfoRow, MediaGrid, SectionCard, useRun } from '../components/ops/ui';
import { QrActions } from '../components/ops/QrActions';
import { asArray, bpsToPct, pctToBps } from '../components/ops/opsUtils';

function CommissionDialog({ shopId, current, open, onClose }: { shopId: string; current: number | null; open: boolean; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const [useCategory, setUseCategory] = useState(current == null);
  const [pct, setPct] = useState(bpsToPct(current));
  const [reason, setReason] = useState('');
  const [save, { isLoading }] = useOpsShopCommissionMutation();
  const run = useRun();
  const bps = pctToBps(pct);
  const invalidPct = !useCategory && (bps === null || bps < 0 || bps > 5000);
  const invalid = invalidPct || reason.trim().length < 5;
  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('shops.commissionTitle')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <FormControlLabel control={<Checkbox checked={useCategory} onChange={(e) => setUseCategory(e.target.checked)} />} label={t('shops.useCategoryRates')} />
          {!useCategory && (
            <TextField
              label={t('ops.commissionPct')}
              value={pct}
              onChange={(e) => setPct(e.target.value)}
              inputMode="decimal"
              error={invalidPct && pct !== ''}
              helperText={t('ops.commissionInvalid')}
              slotProps={{ input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }}
            />
          )}
          <TextField label={t('common.reason')} value={reason} onChange={(e) => setReason(e.target.value)} multiline minRows={2} helperText={t('common.reasonHint')} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button
          variant="contained"
          disabled={invalid || isLoading}
          onClick={() =>
            void run(() => save({ id: shopId, commissionBps: useCategory ? null : bps, reason: reason.trim() }).unwrap(), t('common.saved')).then((ok) => ok && onClose())
          }
        >
          {isLoading ? t('common.saving') : t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default function ShopDetailPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation('admin');
  const { data: s, isLoading, error, refetch } = useOpsShopQuery(id);
  const [decide, { isLoading: deciding }] = useOpsShopDecisionMutation();
  const [commissionOpen, setCommissionOpen] = useState(false);
  const run = useRun();

  if (isLoading) return <LoadingSkeleton variant="detail" />;
  if (error || !s) return <ErrorState error={error} onRetry={refetch} />;
  const licences = asArray<Licence>(s.licences);

  return (
    <Box>
      <Button component={RouterLink} to="/admin/shops" startIcon={<ArrowBackIcon />} sx={{ mb: 1 }}>
        {t('nav.shops')}
      </Button>
      <PageHeader
        title={
          <Box className="flex flex-wrap items-center gap-2">
            {s.name}
            <StatusChip status={s.status} />
            {s.status === 'APPROVED' && <Chip size="small" variant="outlined" color={s.isOpen ? 'success' : 'default'} label={s.isOpen ? t('shops.open') : t('shops.closed')} />}
          </Box>
        }
        subtitle={`${s.code} · ${t(`shops.categories.${s.category}`)}${s.nameKn ? ` · ${s.nameKn}` : ''}`}
        actions={
          <DecisionActions
            status={s.status}
            name={s.name}
            withCommission
            loading={deciding}
            onDecide={(decision, reason, commissionBps) => run(() => decide({ id, decision, reason, commissionBps }).unwrap(), t(`ops.decided.${decision}`))}
          />
        }
      />
      {s.rejectionReason && s.status !== 'APPROVED' && (
        <Typography color="error" variant="body2" sx={{ mb: 2 }}>
          {t('ops.lastReason')}: {s.rejectionReason}
        </Typography>
      )}

      <Box className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <DashboardCard label={t('shops.listedItems')} value={s.stats.listedItems} />
        <DashboardCard label={t('shops.deliveredOrders')} value={s.stats.deliveredOrders} />
        <DashboardCard label={t('shops.gmv')} value={formatINR(s.stats.gmvPaise)} />
        <DashboardCard label={t('shops.commissionEarned')} value={formatINR(s.stats.commissionPaise)} />
      </Box>

      <Box className="grid gap-3 lg:grid-cols-2">
        <SectionCard title={t('shops.shopInfo')}>
          <InfoRow label={t('shops.phone')}>{s.phone}</InfoRow>
          <InfoRow label={t('shops.email')}>{s.email ?? '–'}</InfoRow>
          <InfoRow label={t('shops.address')}>
            {s.addressLine}, {s.pincode}
          </InfoRow>
          <InfoRow label={t('shops.zone')}>{s.zone?.name ?? t('common.none')}</InfoRow>
          <InfoRow label={t('shops.radius')}>{s.serviceRadiusKm} km</InfoRow>
          <InfoRow label={t('shops.hours')}>
            {s.openingTime}–{s.closingTime}
          </InfoRow>
          <InfoRow label={t('shops.prep')}>{t('shops.minutes', { count: s.avgPrepMinutes })}</InfoRow>
          <InfoRow label={t('shops.rating')}>
            {s.rating.toFixed(1)} ({s.ratingCount})
          </InfoRow>
          <InfoRow label={t('shops.approvedBy')}>{s.approvedAt ? `${s.approvedByName ?? '–'} · ${fmtDate(s.approvedAt)}` : '–'}</InfoRow>
          {s.description && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              {s.description}
            </Typography>
          )}
        </SectionCard>

        <SectionCard title={t('shops.ownerAndBank')}>
          <InfoRow label={t('shops.owner')}>
            <RouterLink to={`/admin/users/${s.owner.id}`}>{s.owner.fullName}</RouterLink>
          </InfoRow>
          <InfoRow label={t('shops.phone')}>{s.owner.phone ?? '–'}</InfoRow>
          <InfoRow label={t('shops.email')}>{s.owner.email ?? '–'}</InfoRow>
          <InfoRow label={t('shops.business')}>{s.owner.businessName ?? '–'}</InfoRow>
          <InfoRow label={t('shops.gstin')}>{s.owner.gstin ?? '–'}</InfoRow>
          <InfoRow label={t('shops.pan')}>{s.owner.pan ?? '–'}</InfoRow>
          <InfoRow label={t('shops.bankAccount')}>{s.owner.bank.accountMasked ?? '–'}</InfoRow>
          <InfoRow label={t('shops.ifsc')}>{s.owner.bank.ifsc ?? '–'}</InfoRow>
          <InfoRow label={t('shops.holder')}>{s.owner.bank.holder ?? '–'}</InfoRow>
          <Typography variant="caption" color="text.secondary">
            {t('shops.bankMaskedNote')}
          </Typography>
        </SectionCard>

        <SectionCard
          title={t('shops.commission')}
          actions={
            <Button size="small" onClick={() => setCommissionOpen(true)}>
              {t('common.edit')}
            </Button>
          }
        >
          <Typography variant="h4">{s.commissionBps == null ? t('shops.categoryRates') : fmtBps(s.commissionBps)}</Typography>
          <Typography variant="body2" color="text.secondary">
            {t('shops.commissionHelp')}
          </Typography>
        </SectionCard>

        <SectionCard title={t('shops.photos')}>
          <MediaGrid items={s.photos.map((url, i) => ({ url, label: `${t('shops.photo')} ${i + 1}` }))} />
        </SectionCard>

        <SectionCard title={t('shops.licences')}>
          {licences.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t('shops.noLicences')}
            </Typography>
          ) : (
            licences.map((l, i) => (
              <InfoRow key={`${l.type}-${i}`} label={l.type}>
                {l.number}
                {l.expiresAt ? ` · ${t('shops.expires')} ${fmtDate(l.expiresAt)}` : ''}
                {l.url && (
                  <Button size="small" href={l.url} target="_blank" rel="noopener noreferrer">
                    {t('ops.openFile')}
                  </Button>
                )}
              </InfoRow>
            ))
          )}
        </SectionCard>

        <SectionCard title={t('shops.paymentQrs')}>
          {s.merchantQrs.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t('shops.noQrs')}
            </Typography>
          ) : (
            <Stack spacing={2}>
              {s.merchantQrs.map((q) => (
                <Box key={q.id} className="flex flex-wrap items-start gap-3">
                  <MediaGrid items={[{ url: q.qrImageUrl }]} size={80} />
                  <Box sx={{ flex: 1, minWidth: 160 }}>
                    <Typography fontWeight={600}>{q.merchantName}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {t(`approvals.providers.${q.provider}`)} · {q.upiId ?? t('approvals.noUpiId')}
                    </Typography>
                    <Box className="my-1 flex gap-1">
                      <StatusChip status={q.ownershipStatus} />
                      {!q.isActive && <Chip size="small" label={t('common.inactive')} />}
                    </Box>
                    <QrActions id={q.id} merchantName={q.merchantName} status={q.ownershipStatus} />
                  </Box>
                </Box>
              ))}
            </Stack>
          )}
        </SectionCard>

        <SectionCard title={t('ops.history')}>
          {s.history.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t('ops.noHistory')}
            </Typography>
          ) : (
            s.history.map((h, i) => (
              <InfoRow key={i} label={fmtDateTime(h.at)}>
                <strong>{h.action.replace(/_/g, ' ').toLowerCase()}</strong> · {h.actorName ?? t('ops.system')}
                {h.after && typeof h.after === 'object' && 'reason' in h.after && (h.after as { reason?: string }).reason ? (
                  <Typography variant="caption" display="block" color="text.secondary">
                    {(h.after as { reason: string }).reason}
                  </Typography>
                ) : null}
              </InfoRow>
            ))
          )}
        </SectionCard>
      </Box>
      {commissionOpen && <CommissionDialog shopId={id} current={s.commissionBps} open onClose={() => setCommissionOpen(false)} />}
    </Box>
  );
}
