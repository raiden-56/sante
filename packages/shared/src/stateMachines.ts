import type { OrderStatus, PaymentStatus, RoleCode } from './enums.js';

/**
 * Allowed order transitions and which roles may perform them.
 * The API enforces this; the UI only uses it to decide which buttons to show.
 */
export const ORDER_TRANSITIONS: Record<OrderStatus, Partial<Record<OrderStatus, RoleCode[]>>> = {
  PLACED: {
    ACCEPTED: ['RETAILER', 'WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF', 'SUPER_ADMIN'],
    REJECTED: ['RETAILER', 'WAREHOUSE_MANAGER', 'SUPER_ADMIN'],
    CANCELLED: ['CUSTOMER', 'SUPER_ADMIN'],
  },
  ACCEPTED: {
    PREPARING: ['RETAILER', 'WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF', 'SUPER_ADMIN'],
    CANCELLED: ['CUSTOMER', 'RETAILER', 'WAREHOUSE_MANAGER', 'SUPER_ADMIN'],
  },
  PREPARING: {
    PACKED: ['RETAILER', 'WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF', 'SUPER_ADMIN'],
    CANCELLED: ['RETAILER', 'WAREHOUSE_MANAGER', 'SUPER_ADMIN'],
  },
  PACKED: {
    RIDER_ASSIGNED: ['RETAILER', 'WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF', 'DELIVERY_PARTNER', 'SUPER_ADMIN'],
    CANCELLED: ['SUPER_ADMIN'],
  },
  RIDER_ASSIGNED: {
    PICKED_UP: ['DELIVERY_PARTNER'],
    PACKED: ['DELIVERY_PARTNER', 'SUPER_ADMIN'], // rider rejected / reassignment returns order to the pool
    CANCELLED: ['SUPER_ADMIN'],
  },
  PICKED_UP: {
    OUT_FOR_DELIVERY: ['DELIVERY_PARTNER'],
    CANCELLED: ['SUPER_ADMIN'],
  },
  OUT_FOR_DELIVERY: {
    DELIVERED: ['DELIVERY_PARTNER'],
    CANCELLED: ['SUPER_ADMIN'],
  },
  DELIVERED: {},
  CANCELLED: {},
  REJECTED: {},
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus, role?: RoleCode): boolean {
  const allowed = ORDER_TRANSITIONS[from]?.[to];
  if (!allowed) return false;
  return role ? allowed.includes(role) : true;
}

export const TERMINAL_ORDER_STATUSES: OrderStatus[] = ['DELIVERED', 'CANCELLED', 'REJECTED'];
export const ACTIVE_ORDER_STATUSES: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'PACKED',
  'RIDER_ASSIGNED',
  'PICKED_UP',
  'OUT_FOR_DELIVERY',
];

/** Customer-facing tracking timeline (terminal failure states are shown separately). */
export const ORDER_TIMELINE: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'PACKED',
  'RIDER_ASSIGNED',
  'PICKED_UP',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

/** Customers may self-cancel only before the order is being prepared. */
export const CUSTOMER_CANCELLABLE: OrderStatus[] = ['PLACED', 'ACCEPTED'];

export const PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  PENDING: ['AWAITING_VERIFICATION', 'VERIFIED', 'FAILED'],
  AWAITING_VERIFICATION: ['VERIFIED', 'FAILED', 'PARTIALLY_PAID', 'DISPUTED'],
  PARTIALLY_PAID: ['VERIFIED', 'DISPUTED', 'REFUNDED'],
  VERIFIED: ['DISPUTED', 'REFUNDED', 'AWAITING_VERIFICATION'], // AWAITING_VERIFICATION = admin reversal
  DISPUTED: ['VERIFIED', 'REFUNDED', 'FAILED', 'AWAITING_VERIFICATION'],
  FAILED: ['AWAITING_VERIFICATION'],
  REFUNDED: [],
};

export function canTransitionPayment(from: PaymentStatus, to: PaymentStatus): boolean {
  return PAYMENT_TRANSITIONS[from].includes(to);
}
