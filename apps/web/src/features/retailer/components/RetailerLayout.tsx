import { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Box, Chip, CircularProgress, MenuItem, TextField, Typography } from '@mui/material';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import QrCode2OutlinedIcon from '@mui/icons-material/QrCode2Outlined';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import AssessmentOutlinedIcon from '@mui/icons-material/AssessmentOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import { useTranslation } from 'react-i18next';
import { OpsLayout, type NavItem } from '@/shared/components/OpsLayout';
import { ErrorState } from '@/shared/components/Feedback';
import { storage } from '@/shared/utils/storage';
import { useRetailerOrderCountsQuery, useRetailerShopsQuery } from '../api';
import { CurrentShopContext, SHOP_STORAGE_KEY } from '../hooks/useCurrentShop';
import { useNewOrderAlert } from '../hooks/useNewOrderAlert';

/** Shell for /retailer/*: shop switcher, navigation with a live "new orders" badge, new-order beep. */
export function RetailerLayout() {
  const { t } = useTranslation('retailer');
  const { data: shops, isLoading, error, refetch } = useRetailerShopsQuery();
  const [selected, setSelected] = useState<string | null>(() => storage.get<string>(SHOP_STORAGE_KEY));

  const shop = useMemo(() => shops?.find((s) => s.id === selected) ?? shops?.[0], [shops, selected]);
  const shopId = shop?.id ?? '';

  useEffect(() => {
    if (shop && shop.id !== selected) setSelected(shop.id);
  }, [shop, selected]);

  const { data: counts } = useRetailerOrderCountsQuery(shopId, { skip: !shopId, pollingInterval: 30_000 });
  const placed = counts ? (counts.PLACED ?? 0) : undefined;
  useNewOrderAlert(shopId, placed);

  const setShopId = (id: string) => {
    setSelected(id);
    storage.set(SHOP_STORAGE_KEY, id);
  };

  if (isLoading) {
    return (
      <Box className="flex min-h-[60vh] items-center justify-center" role="status" aria-label={t('common.loading')}>
        <CircularProgress />
      </Box>
    );
  }
  if (error) {
    return (
      <Box className="mx-auto max-w-xl p-4">
        <ErrorState error={error} onRetry={() => void refetch()} title={t('common.loadFailed')} />
      </Box>
    );
  }
  if (!shops || shops.length === 0 || !shop) return <Navigate to="/retailer/application" replace />;

  const nav: NavItem[] = [
    { to: '/retailer', label: t('nav.dashboard'), icon: <DashboardOutlinedIcon />, end: true },
    {
      to: '/retailer/orders',
      label: t('nav.orders'),
      icon: <ReceiptLongOutlinedIcon />,
      badge: placed ? <Chip size="small" color="secondary" label={placed} aria-label={t('orders.newBadge', { count: placed })} /> : undefined,
    },
    { to: '/retailer/products', label: t('nav.products'), icon: <CategoryOutlinedIcon /> },
    { to: '/retailer/inventory', label: t('nav.inventory'), icon: <Inventory2OutlinedIcon /> },
    { to: '/retailer/payments', label: t('nav.payments'), icon: <QrCode2OutlinedIcon /> },
    { to: '/retailer/earnings', label: t('nav.earnings'), icon: <AccountBalanceWalletOutlinedIcon /> },
    { to: '/retailer/reports', label: t('nav.reports'), icon: <AssessmentOutlinedIcon /> },
    { to: '/retailer/settings', label: t('nav.settings'), icon: <SettingsOutlinedIcon /> },
  ];

  const footer = (
    <Box>
      {shops.length > 1 ? (
        <TextField select size="small" label={t('switcher.label')} value={shop.id} onChange={(e) => setShopId(e.target.value)}>
          {shops.map((s) => (
            <MenuItem key={s.id} value={s.id}>
              {s.name}
            </MenuItem>
          ))}
        </TextField>
      ) : (
        <Typography variant="body2" fontWeight={600} noWrap>
          {shop.name}
        </Typography>
      )}
      <Box className="mt-1 flex flex-wrap items-center gap-1">
        <Chip size="small" color={shop.isOpen ? 'success' : 'default'} variant="outlined" label={shop.isOpen ? t('switcher.open') : t('switcher.closed')} />
        {shop.status !== 'APPROVED' && <Chip size="small" color="warning" variant="outlined" label={t(`approval.${shop.status}`)} />}
      </Box>
    </Box>
  );

  return (
    <CurrentShopContext.Provider value={{ shopId: shop.id, shop, shops, setShopId }}>
      <OpsLayout title={t('title')} nav={nav} footer={footer} />
    </CurrentShopContext.Provider>
  );
}
