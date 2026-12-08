import { useState } from 'react';
import { Badge, Box, Drawer, IconButton, Tab, Tabs, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/shared/components/Feedback';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { StatusChip } from '@/shared/components/StatusChip';
import { useApprovalCountsQuery } from '../api/shellApi';
import { useOpsMerchantQrsQuery, useOpsRidersQuery, useOpsShopsQuery, type MerchantQrRow, type RiderRow, type ShopRow } from '../api/opsApi';
import { useListParams } from '../hooks/useListParams';
import { fmtDateTime } from '../utils/format';
import { ShopReviewPanel, RiderReviewPanel } from '../components/ops/ReviewPanels';
import { QrActions } from '../components/ops/QrActions';
import { MediaGrid, SearchBox } from '../components/ops/ui';

type TabKey = 'shops' | 'riders' | 'qrs';

/** Pending shop applications, rider applications and merchant QR verifications in one queue. */
export default function ApprovalsPage() {
  const { t } = useTranslation('admin');
  const lp = useListParams({ pageSize: 20 });
  const tab = (lp.get('tab') as TabKey) ?? 'shops';
  const [review, setReview] = useState<{ kind: 'shop' | 'rider'; id: string } | null>(null);
  const { data: counts } = useApprovalCountsQuery();
  const args = { ...lp.query(['q']), status: 'PENDING' };

  const shops = useOpsShopsQuery(args, { skip: tab !== 'shops' });
  const riders = useOpsRidersQuery(args, { skip: tab !== 'riders' });
  const qrs = useOpsMerchantQrsQuery(args, { skip: tab !== 'qrs' });

  const shopCols: Column<ShopRow>[] = [
    { key: 'name', header: t('shops.name'), render: (r) => <><strong>{r.name}</strong><Typography variant="caption" display="block" color="text.secondary">{r.code}</Typography></> },
    { key: 'owner', header: t('shops.owner'), render: (r) => `${r.ownerName} · ${r.ownerPhone ?? ''}` },
    { key: 'category', header: t('shops.category'), render: (r) => t(`shops.categories.${r.category}`), hideOnMobile: true },
    { key: 'pincode', header: t('shops.pincode'), render: (r) => r.pincode, hideOnMobile: true },
    { key: 'createdAt', header: t('approvals.applied'), render: (r) => fmtDateTime(r.createdAt) },
  ];
  const riderCols: Column<RiderRow>[] = [
    { key: 'name', header: t('riders.name'), render: (r) => <strong>{r.fullName}</strong> },
    { key: 'phone', header: t('riders.phone'), render: (r) => r.phone ?? '–' },
    { key: 'vehicle', header: t('riders.vehicle'), render: (r) => `${t(`riders.vehicleTypes.${r.vehicleType}`)} · ${r.vehicleNumber}` },
    { key: 'zone', header: t('riders.homeZone'), render: (r) => r.homeZoneName ?? '–', hideOnMobile: true },
    { key: 'createdAt', header: t('approvals.applied'), render: (r) => fmtDateTime(r.createdAt) },
  ];
  const qrCols: Column<MerchantQrRow>[] = [
    { key: 'qr', header: t('approvals.qr'), render: (r) => <MediaGrid items={[{ url: r.qrImageUrl }]} size={64} /> },
    { key: 'owner', header: t('approvals.owner'), render: (r) => <><strong>{r.ownerName}</strong><Typography variant="caption" display="block" color="text.secondary">{t(`approvals.ownerType.${r.ownerType}`)}</Typography></> },
    { key: 'merchant', header: t('approvals.merchant'), render: (r) => <>{r.merchantName}<Typography variant="caption" display="block" color="text.secondary">{t(`approvals.providers.${r.provider}`)} · {r.upiId ?? t('approvals.noUpiId')}</Typography></> },
    { key: 'status', header: t('common.status'), render: (r) => <StatusChip status={r.ownershipStatus} />, hideOnMobile: true },
    { key: 'actions', header: t('common.actions'), render: (r) => <QrActions id={r.id} merchantName={r.merchantName} status={r.ownershipStatus} /> },
  ];

  const tabLabel = (key: TabKey, n: number | undefined) => (
    <Badge color="secondary" badgeContent={n ?? 0} max={99} sx={{ '& .MuiBadge-badge': { right: -14 } }}>
      {t(`approvals.tabs.${key}`)}
    </Badge>
  );

  return (
    <Box>
      <PageHeader title={t('nav.approvals')} subtitle={t('approvals.subtitle')} />
      <Tabs value={tab} onChange={(_, v: TabKey) => lp.set({ tab: v === 'shops' ? undefined : v, q: undefined })} variant="scrollable" allowScrollButtonsMobile sx={{ mb: 2 }}>
        <Tab value="shops" label={tabLabel('shops', counts?.shops)} sx={{ pr: 4 }} />
        <Tab value="riders" label={tabLabel('riders', counts?.riders)} sx={{ pr: 4 }} />
        <Tab value="qrs" label={tabLabel('qrs', counts?.merchantQrs)} sx={{ pr: 4 }} />
      </Tabs>
      {tab === 'shops' && (
        <DataTable
          columns={shopCols}
          rows={shops.data?.data}
          rowKey={(r) => r.id}
          loading={shops.isFetching}
          error={shops.error}
          onRetry={shops.refetch}
          meta={shops.data?.meta}
          onPageChange={lp.setPage}
          onRowClick={(r) => setReview({ kind: 'shop', id: r.id })}
          emptyTitle={t('approvals.emptyShops')}
          emptyBody={t('approvals.emptyBody')}
          toolbar={<SearchBox value={lp.get('q')} onChange={(q) => lp.set({ q })} />}
        />
      )}
      {tab === 'riders' && (
        <DataTable
          columns={riderCols}
          rows={riders.data?.data}
          rowKey={(r) => r.userId}
          loading={riders.isFetching}
          error={riders.error}
          onRetry={riders.refetch}
          meta={riders.data?.meta}
          onPageChange={lp.setPage}
          onRowClick={(r) => setReview({ kind: 'rider', id: r.userId })}
          emptyTitle={t('approvals.emptyRiders')}
          emptyBody={t('approvals.emptyBody')}
          toolbar={<SearchBox value={lp.get('q')} onChange={(q) => lp.set({ q })} />}
        />
      )}
      {tab === 'qrs' && (
        <DataTable
          columns={qrCols}
          rows={qrs.data?.data}
          rowKey={(r) => r.id}
          loading={qrs.isFetching}
          error={qrs.error}
          onRetry={qrs.refetch}
          meta={qrs.data?.meta}
          onPageChange={lp.setPage}
          emptyTitle={t('approvals.emptyQrs')}
          emptyBody={t('approvals.qrHint')}
          toolbar={<SearchBox value={lp.get('q')} onChange={(q) => lp.set({ q })} />}
        />
      )}
      <Drawer anchor="right" open={!!review} onClose={() => setReview(null)} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 480 }, p: 2 } } }}>
        <Box className="mb-2 flex items-center justify-between">
          <Typography variant="h5">{t('approvals.review')}</Typography>
          <IconButton onClick={() => setReview(null)} aria-label={t('common.cancel')}>
            <CloseIcon />
          </IconButton>
        </Box>
        {review?.kind === 'shop' && <ShopReviewPanel id={review.id} onDone={() => setReview(null)} />}
        {review?.kind === 'rider' && <RiderReviewPanel userId={review.id} onDone={() => setReview(null)} />}
      </Drawer>
    </Box>
  );
}
