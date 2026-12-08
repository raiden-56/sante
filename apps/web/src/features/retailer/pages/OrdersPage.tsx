import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge, Box, Tab, Tabs, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { formatINR, type OrderSummaryDTO } from '@santhe/shared';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useRetailerOrderCountsQuery, useRetailerOrdersQuery } from '../api';
import { OrderDrawer } from '../components/OrderDrawer';
import { useCurrentShop } from '../hooks/useCurrentShop';
import { ORDER_TABS, statusesForTab, tabCount, type OrderTabKey } from '../utils';

/** Order board: one tab per stage; new orders arrive live through socket invalidation + polling. */
export function OrdersPage() {
  const { t, i18n } = useTranslation('retailer');
  const { shopId } = useCurrentShop();
  const [params, setParams] = useSearchParams();
  const tab = (ORDER_TABS.some((x) => x.key === params.get('tab')) ? params.get('tab') : 'new') as OrderTabKey;
  const openId = params.get('order');
  const [page, setPage] = useState({ page: 1, pageSize: 20 });
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');

  useEffect(() => {
    const h = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(h);
  }, [q]);
  useEffect(() => setPage((p) => ({ ...p, page: 1 })), [tab, debounced, shopId]);

  const { data: counts } = useRetailerOrderCountsQuery(shopId, { pollingInterval: 30_000 });
  const list = useRetailerOrdersQuery(
    { shopId, statuses: statusesForTab(tab), page: page.page, pageSize: page.pageSize, q: debounced || undefined },
    { pollingInterval: tab === 'new' ? 30_000 : 0 },
  );

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const time = (iso: string) => new Date(iso).toLocaleString(i18n.language === 'kn' ? 'kn-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' });

  const columns: Column<OrderSummaryDTO>[] = [
    {
      key: 'order',
      header: t('orders.order'),
      render: (o) => (
        <Box>
          <Typography fontWeight={600} variant="body2">
            {o.orderNumber}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {o.customerName}
          </Typography>
        </Box>
      ),
    },
    { key: 'placed', header: t('orders.placed'), render: (o) => time(o.placedAt) },
    { key: 'items', header: t('orders.itemsCol'), render: (o) => t('orders.items', { count: o.itemCount }), hideOnMobile: true },
    { key: 'total', header: t('orders.total'), align: 'right', render: (o) => formatINR(o.totalPaise) },
    { key: 'payment', header: t('orders.payment'), render: (o) => <StatusChip status={o.paymentStatus} />, hideOnMobile: true },
    { key: 'status', header: t('orders.status'), render: (o) => <StatusChip status={o.status} /> },
  ];

  return (
    <Box>
      <PageHeader title={t('orders.title')} subtitle={t('orders.liveHint')} />
      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 2 }}>
        <Tabs value={tab} onChange={(_, v: OrderTabKey) => setParam('tab', v)} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile aria-label={t('orders.title')}>
          {ORDER_TABS.map((x) => {
            const n = tabCount(counts, x.key);
            return (
              <Tab
                key={x.key}
                value={x.key}
                label={
                  <Badge color={x.key === 'new' ? 'secondary' : 'primary'} badgeContent={n} max={99} sx={{ '& .MuiBadge-badge': { right: -12 } }}>
                    <span>{t(`orders.tabs.${x.key}`)}</span>
                  </Badge>
                }
                sx={{ pr: n ? 3.5 : 2 }}
              />
            );
          })}
        </Tabs>
      </Box>
      <DataTable
        columns={columns}
        rows={list.data?.data}
        rowKey={(o) => o.id}
        loading={list.isFetching}
        error={list.error}
        onRetry={() => void list.refetch()}
        meta={list.data?.meta}
        onPageChange={(p, s) => setPage({ page: p, pageSize: s })}
        onRowClick={(o) => setParam('order', o.id)}
        emptyTitle={t(`orders.empty.${tab}`)}
        emptyBody={tab === 'new' ? t('orders.emptyNewBody') : undefined}
        toolbar={<TextField size="small" placeholder={t('orders.search')} value={q} onChange={(e) => setQ(e.target.value)} sx={{ maxWidth: 260 }} slotProps={{ htmlInput: { 'aria-label': t('orders.search') } }} />}
      />
      <OrderDrawer orderId={openId} onClose={() => setParam('order', null)} />
    </Box>
  );
}
