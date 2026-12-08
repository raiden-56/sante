import type { RoleCode } from './enums.js';

/**
 * Permission codes follow `resource:action[:scope]`.
 * `:own` means the API additionally checks ownership (shop owner, assigned rider, order customer).
 * Roles and their permissions are seeded into the database; admins can edit the mapping.
 */
export const PERMISSIONS = {
  // customer
  CATALOG_READ: 'catalog:read',
  CART_MANAGE_OWN: 'cart:manage:own',
  ORDER_CREATE: 'order:create',
  ORDER_READ_OWN: 'order:read:own',
  ORDER_CANCEL_OWN: 'order:cancel:own',
  ADDRESS_MANAGE_OWN: 'address:manage:own',
  REVIEW_CREATE: 'review:create',
  TICKET_CREATE: 'ticket:create',
  // retailer
  SHOP_MANAGE_OWN: 'shop:manage:own',
  SHOP_INVENTORY_MANAGE_OWN: 'shop-inventory:manage:own',
  SHOP_ORDER_MANAGE_OWN: 'shop-order:manage:own',
  SHOP_REPORTS_OWN: 'shop-reports:read:own',
  MERCHANT_QR_MANAGE_OWN: 'merchant-qr:manage:own',
  // warehouse
  WAREHOUSE_INVENTORY_MANAGE: 'warehouse-inventory:manage',
  WAREHOUSE_ORDER_MANAGE: 'warehouse-order:manage',
  WAREHOUSE_PURCHASE_MANAGE: 'warehouse-purchase:manage',
  WAREHOUSE_REPORTS: 'warehouse-reports:read',
  // delivery
  DELIVERY_TASK_MANAGE_OWN: 'delivery-task:manage:own',
  // payments
  PAYMENT_VERIFY: 'payment:verify',
  PAYMENT_REVERSE: 'payment:reverse',
  PAYMENT_RECONCILE: 'payment:reconcile',
  // support
  TICKET_MANAGE: 'ticket:manage',
  // admin
  ADMIN_DASHBOARD: 'admin:dashboard',
  USER_MANAGE: 'user:manage',
  SHOP_APPROVE: 'shop:approve',
  WAREHOUSE_MANAGE: 'warehouse:manage',
  RIDER_MANAGE: 'rider:manage',
  CATALOG_MANAGE: 'catalog:manage',
  ORDER_MANAGE_ALL: 'order:manage:all',
  REFUND_MANAGE: 'refund:manage',
  SETTLEMENT_MANAGE: 'settlement:manage',
  COUPON_MANAGE: 'coupon:manage',
  ZONE_MANAGE: 'zone:manage',
  SETTINGS_MANAGE: 'settings:manage',
  ROLE_MANAGE: 'role:manage',
  AUDIT_READ: 'audit:read',
  NOTIFICATION_BROADCAST: 'notification:broadcast',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const P = PERMISSIONS;

const CUSTOMER_PERMS: PermissionCode[] = [
  P.CATALOG_READ,
  P.CART_MANAGE_OWN,
  P.ORDER_CREATE,
  P.ORDER_READ_OWN,
  P.ORDER_CANCEL_OWN,
  P.ADDRESS_MANAGE_OWN,
  P.REVIEW_CREATE,
  P.TICKET_CREATE,
];

export const DEFAULT_ROLE_PERMISSIONS: Record<RoleCode, PermissionCode[]> = {
  CUSTOMER: CUSTOMER_PERMS,
  RETAILER: [
    P.CATALOG_READ,
    P.SHOP_MANAGE_OWN,
    P.SHOP_INVENTORY_MANAGE_OWN,
    P.SHOP_ORDER_MANAGE_OWN,
    P.SHOP_REPORTS_OWN,
    P.MERCHANT_QR_MANAGE_OWN,
    P.PAYMENT_VERIFY,
    P.TICKET_CREATE,
  ],
  DELIVERY_PARTNER: [P.DELIVERY_TASK_MANAGE_OWN, P.PAYMENT_VERIFY, P.TICKET_CREATE],
  WAREHOUSE_MANAGER: [
    P.CATALOG_READ,
    P.WAREHOUSE_INVENTORY_MANAGE,
    P.WAREHOUSE_ORDER_MANAGE,
    P.WAREHOUSE_PURCHASE_MANAGE,
    P.WAREHOUSE_REPORTS,
    P.PAYMENT_VERIFY,
  ],
  // Staff hand orders to riders at the dock, so they may confirm UPI payments for their own warehouse.
  WAREHOUSE_STAFF: [P.CATALOG_READ, P.WAREHOUSE_ORDER_MANAGE, P.PAYMENT_VERIFY],
  SUPPORT_AGENT: [P.TICKET_MANAGE, P.ORDER_MANAGE_ALL],
  SUPER_ADMIN: Object.values(P) as PermissionCode[],
};

/** Where each role lands after sign-in. */
export const ROLE_HOME: Record<RoleCode, string> = {
  CUSTOMER: '/',
  RETAILER: '/retailer',
  DELIVERY_PARTNER: '/delivery',
  WAREHOUSE_MANAGER: '/warehouse',
  WAREHOUSE_STAFF: '/warehouse',
  SUPPORT_AGENT: '/admin',
  SUPER_ADMIN: '/admin',
};
