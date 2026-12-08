import type { RoleCode } from '@santhe/shared';

/** Navigation model for the warehouse area. Pure – unit-tested. */

export type WarehouseNavKey =
  | 'dashboard'
  | 'picking'
  | 'dispatch'
  | 'orders'
  | 'inventory'
  | 'inward'
  | 'batches'
  | 'damaged'
  | 'purchaseOrders'
  | 'suppliers'
  | 'transfers'
  | 'reports'
  | 'qr';

export interface WarehouseNavDef {
  key: WarehouseNavKey;
  path: string;
  /** true = shown to WAREHOUSE_STAFF (pickers/packers) as well as managers. */
  staff: boolean;
}

export const WAREHOUSE_NAV: WarehouseNavDef[] = [
  { key: 'dashboard', path: '/warehouse', staff: false },
  { key: 'picking', path: '/warehouse/picking', staff: true },
  { key: 'dispatch', path: '/warehouse/dispatch', staff: true },
  { key: 'orders', path: '/warehouse/orders', staff: true },
  { key: 'inventory', path: '/warehouse/inventory', staff: false },
  { key: 'inward', path: '/warehouse/inward', staff: false },
  { key: 'batches', path: '/warehouse/batches', staff: false },
  { key: 'damaged', path: '/warehouse/damaged', staff: false },
  { key: 'purchaseOrders', path: '/warehouse/purchase-orders', staff: false },
  { key: 'suppliers', path: '/warehouse/suppliers', staff: false },
  { key: 'transfers', path: '/warehouse/transfers', staff: false },
  { key: 'reports', path: '/warehouse/reports', staff: false },
  { key: 'qr', path: '/warehouse/qr', staff: false },
];

/** Managers and super admins get everything; anyone else (staff) only the picking/packing/order screens. */
export function isWarehouseManager(roles: readonly RoleCode[] | undefined): boolean {
  return !!roles && (roles.includes('WAREHOUSE_MANAGER') || roles.includes('SUPER_ADMIN'));
}

export function navForRoles(roles: readonly RoleCode[] | undefined): WarehouseNavDef[] {
  const manager = isWarehouseManager(roles);
  return WAREHOUSE_NAV.filter((n) => manager || n.staff);
}

/** Where /warehouse lands: the dashboard for managers, the pick queue for staff. */
export function warehouseHome(roles: readonly RoleCode[] | undefined): string {
  return isWarehouseManager(roles) ? '/warehouse' : '/warehouse/picking';
}
