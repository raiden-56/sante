import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { MenuItem, TextField, Typography } from '@mui/material';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import QrCodeScannerIcon from '@mui/icons-material/QrCodeScanner';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import MoveToInboxOutlinedIcon from '@mui/icons-material/MoveToInboxOutlined';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import BrokenImageOutlinedIcon from '@mui/icons-material/BrokenImageOutlined';
import ShoppingCartCheckoutOutlinedIcon from '@mui/icons-material/ShoppingCartCheckoutOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';
import AssessmentOutlinedIcon from '@mui/icons-material/AssessmentOutlined';
import QrCode2OutlinedIcon from '@mui/icons-material/QrCode2Outlined';
import { useTranslation } from 'react-i18next';
import { useAppSelector } from '@/app/store';
import { OpsLayout, type NavItem } from '@/shared/components/OpsLayout';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { storage } from '@/shared/utils/storage';
import { useWhMineQuery } from './api';
import { isWarehouseManager, navForRoles, type WarehouseNavKey } from './logic/nav';
import type { WarehouseSummary } from './types';

interface WarehouseCtx {
  warehouseId: string;
  warehouse: WarehouseSummary;
  warehouses: WarehouseSummary[];
  isManager: boolean;
  setWarehouseId: (id: string) => void;
}

interface GateValue {
  state: WarehouseCtx | null;
  fallback: ReactNode;
}

const Ctx = createContext<GateValue | null>(null);

/** Current warehouse for every page under /warehouse. */
export function useWarehouse(): WarehouseCtx {
  const v = useContext(Ctx)?.state;
  if (!v) throw new Error('useWarehouse must be used inside WarehouseGate');
  return v;
}

export function useIsWarehouseManager() {
  const roles = useAppSelector((s) => s.auth.user?.roles);
  return isWarehouseManager(roles);
}

const ICONS: Record<WarehouseNavKey, ReactNode> = {
  dashboard: <DashboardOutlinedIcon fontSize="small" />,
  picking: <QrCodeScannerIcon fontSize="small" />,
  dispatch: <LocalShippingOutlinedIcon fontSize="small" />,
  orders: <ReceiptLongOutlinedIcon fontSize="small" />,
  inventory: <Inventory2OutlinedIcon fontSize="small" />,
  inward: <MoveToInboxOutlinedIcon fontSize="small" />,
  batches: <EventBusyOutlinedIcon fontSize="small" />,
  damaged: <BrokenImageOutlinedIcon fontSize="small" />,
  purchaseOrders: <ShoppingCartCheckoutOutlinedIcon fontSize="small" />,
  suppliers: <StorefrontOutlinedIcon fontSize="small" />,
  transfers: <SwapHorizOutlinedIcon fontSize="small" />,
  reports: <AssessmentOutlinedIcon fontSize="small" />,
  qr: <QrCode2OutlinedIcon fontSize="small" />,
};

const STORAGE_KEY = 'warehouse:selected';

export function WarehouseLayout() {
  const { t } = useTranslation('warehouse');
  const roles = useAppSelector((s) => s.auth.user?.roles);
  const { data, isLoading, error, refetch } = useWhMineQuery();
  const [selected, setSelected] = useState<string | null>(() => storage.get<string>(STORAGE_KEY));

  const warehouses = useMemo(() => data ?? [], [data]);
  const current = warehouses.find((w) => w.id === selected) ?? warehouses[0] ?? null;

  useEffect(() => {
    if (current && current.id !== selected) setSelected(current.id);
  }, [current, selected]);

  const setWarehouseId = (id: string) => {
    setSelected(id);
    storage.set(STORAGE_KEY, id);
  };

  const nav: NavItem[] = navForRoles(roles).map((n) => ({ to: n.path, label: t(`nav.${n.key}`), icon: ICONS[n.key], end: n.path === '/warehouse' }));

  const footer =
    warehouses.length > 1 ? (
      <TextField select size="small" label={t('switcher.label')} value={current?.id ?? ''} onChange={(e) => setWarehouseId(e.target.value)}>
        {warehouses.map((w) => (
          <MenuItem key={w.id} value={w.id}>
            {w.code} · {w.name}
          </MenuItem>
        ))}
      </TextField>
    ) : current ? (
      <Typography variant="caption" color="text.secondary">
        {current.code} · {current.name}
      </Typography>
    ) : null;

  let fallback: ReactNode = null;
  if (isLoading) fallback = <LoadingSkeleton variant="detail" />;
  else if (error) fallback = <ErrorState error={error} onRetry={() => void refetch()} />;
  else if (!current) fallback = <EmptyState title={t('switcher.none')} body={t('switcher.noneBody')} />;

  const value = useMemo<GateValue>(
    () => ({
      state: current ? { warehouseId: current.id, warehouse: current, warehouses, isManager: isWarehouseManager(roles), setWarehouseId } : null,
      fallback,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [current, warehouses, roles, isLoading, error],
  );

  return (
    <Ctx.Provider value={value}>
      <OpsLayout title={current ? `${t('title')} · ${current.code}` : t('title')} nav={nav} footer={footer} />
    </Ctx.Provider>
  );
}

/**
 * Wraps every page: shows loading/error/empty while the warehouse list resolves, and a friendly
 * "not available for your role" state on manager-only pages for pickers/packers.
 */
export function WarehouseGate({ children, managerOnly }: { children: ReactNode; managerOnly?: boolean }) {
  const { t } = useTranslation('warehouse');
  const v = useContext(Ctx);
  if (!v) return null;
  if (!v.state) return <>{v.fallback}</>;
  if (managerOnly && !v.state.isManager) return <EmptyState title={t('common.notForRole')} body={t('common.notForRoleBody')} />;
  return <>{children}</>;
}
