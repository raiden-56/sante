import { Box, Button, Chip, Stack, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { StatusChip } from '@/shared/components/StatusChip';
import { ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import {
  useOpsRiderDecisionMutation,
  useOpsRiderQuery,
  useOpsShopDecisionMutation,
  useOpsShopQuery,
  type Licence,
  type RiderDocument,
} from '../../api/opsApi';
import { fmtBps, fmtDateTime } from '../../utils/format';
import { DecisionActions, InfoRow, MediaGrid, useRun } from './ui';
import { asArray } from './opsUtils';

/** Compact shop application review: photos, licences, owner, bank (masked) and decision buttons. */
export function ShopReviewPanel({ id, onDone }: { id: string; onDone?: () => void }) {
  const { t } = useTranslation('admin');
  const { data: s, isLoading, error, refetch } = useOpsShopQuery(id);
  const [decide, { isLoading: deciding }] = useOpsShopDecisionMutation();
  const run = useRun();
  if (isLoading) return <LoadingSkeleton variant="detail" />;
  if (error || !s) return <ErrorState error={error} onRetry={refetch} />;
  const licences = asArray<Licence>(s.licences);
  return (
    <Stack spacing={2}>
      <Box className="flex flex-wrap items-center gap-2">
        <Typography variant="h4">{s.name}</Typography>
        <StatusChip status={s.status} />
        <Chip size="small" label={t(`shops.categories.${s.category}`)} />
      </Box>
      {s.rejectionReason && (
        <Typography variant="body2" color="error">
          {t('ops.lastReason')}: {s.rejectionReason}
        </Typography>
      )}
      <MediaGrid items={s.photos.map((url, i) => ({ url, label: `${t('shops.photo')} ${i + 1}` }))} />
      <Box>
        <InfoRow label={t('shops.owner')}>{s.owner.fullName}</InfoRow>
        <InfoRow label={t('shops.phone')}>{s.phone}</InfoRow>
        <InfoRow label={t('shops.address')}>
          {s.addressLine}, {s.pincode}
        </InfoRow>
        <InfoRow label={t('shops.zone')}>{s.zone?.name ?? t('common.none')}</InfoRow>
        <InfoRow label={t('shops.gstin')}>{s.owner.gstin ?? '–'}</InfoRow>
        <InfoRow label={t('shops.bank')}>
          {s.owner.bank.accountMasked ?? '–'} · {s.owner.bank.ifsc ?? '–'}
        </InfoRow>
        <InfoRow label={t('shops.commission')}>{s.commissionBps == null ? t('shops.categoryRates') : fmtBps(s.commissionBps)}</InfoRow>
        <InfoRow label={t('common.created')}>{fmtDateTime(s.createdAt)}</InfoRow>
      </Box>
      <Box>
        <Typography variant="h6" sx={{ mb: 1 }}>
          {t('shops.licences')}
        </Typography>
        {licences.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            {t('shops.noLicences')}
          </Typography>
        ) : (
          <Stack spacing={1}>
            {licences.map((l, i) => (
              <Box key={`${l.type}-${i}`} className="flex flex-wrap items-center justify-between gap-2">
                <Typography variant="body2">
                  <strong>{l.type}</strong> · {l.number}
                </Typography>
                {l.url && (
                  <Button size="small" href={l.url} target="_blank" rel="noopener noreferrer">
                    {t('ops.openFile')}
                  </Button>
                )}
              </Box>
            ))}
          </Stack>
        )}
      </Box>
      <DecisionActions
        status={s.status}
        name={s.name}
        withCommission
        loading={deciding}
        onDecide={(decision, reason, commissionBps) =>
          run(() => decide({ id, decision, reason, commissionBps }).unwrap(), t(`ops.decided.${decision}`)).then((ok) => {
            if (ok) onDone?.();
            return ok;
          })
        }
      />
      <Button component={RouterLink} to={`/admin/shops/${id}`} variant="text" sx={{ alignSelf: 'flex-start' }}>
        {t('ops.openFullPage')}
      </Button>
    </Stack>
  );
}

/** Compact rider application review: vehicle, licence, documents and decision buttons. */
export function RiderReviewPanel({ userId, onDone }: { userId: string; onDone?: () => void }) {
  const { t } = useTranslation('admin');
  const { data: r, isLoading, error, refetch } = useOpsRiderQuery(userId);
  const [decide, { isLoading: deciding }] = useOpsRiderDecisionMutation();
  const run = useRun();
  if (isLoading) return <LoadingSkeleton variant="detail" />;
  if (error || !r) return <ErrorState error={error} onRetry={refetch} />;
  const docs = asArray<RiderDocument>(r.documents);
  return (
    <Stack spacing={2}>
      <Box className="flex flex-wrap items-center gap-2">
        <Typography variant="h4">{r.fullName}</Typography>
        <StatusChip status={r.status} />
      </Box>
      {r.rejectionReason && (
        <Typography variant="body2" color="error">
          {t('ops.lastReason')}: {r.rejectionReason}
        </Typography>
      )}
      <Box>
        <InfoRow label={t('riders.phone')}>{r.phone ?? '–'}</InfoRow>
        <InfoRow label={t('riders.vehicle')}>
          {t(`riders.vehicleTypes.${r.vehicleType}`)} · {r.vehicleNumber}
        </InfoRow>
        <InfoRow label={t('riders.licence')}>{r.licenceNumber}</InfoRow>
        <InfoRow label={t('riders.homeZone')}>{r.homeZone?.name ?? t('common.none')}</InfoRow>
        <InfoRow label={t('common.created')}>{fmtDateTime(r.createdAt)}</InfoRow>
      </Box>
      <Box>
        <Typography variant="h6" sx={{ mb: 1 }}>
          {t('riders.documents')}
        </Typography>
        <MediaGrid items={docs.map((d) => ({ url: d.url, label: t(`riders.docTypes.${d.type}`, { defaultValue: d.type }) }))} />
      </Box>
      <DecisionActions
        status={r.status}
        name={r.fullName}
        loading={deciding}
        onDecide={(decision, reason) =>
          run(() => decide({ userId, decision, reason }).unwrap(), t(`ops.decided.${decision}`)).then((ok) => {
            if (ok) onDone?.();
            return ok;
          })
        }
      />
      <Button component={RouterLink} to={`/admin/riders/${userId}`} variant="text" sx={{ alignSelf: 'flex-start' }}>
        {t('ops.openFullPage')}
      </Button>
    </Stack>
  );
}
