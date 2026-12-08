import { describe, expect, it } from 'vitest';
import { canTransitionOrder, canTransitionPayment } from '../src/stateMachines';
import { estimateEtaMinutes, haversineKm } from '../src/geo';
import { checkoutSchema, indianPhone, verifyPaymentSchema } from '../src/schemas';

describe('order state machine', () => {
  it('lets the store accept and the customer cancel a placed order', () => {
    expect(canTransitionOrder('PLACED', 'ACCEPTED', 'RETAILER')).toBe(true);
    expect(canTransitionOrder('PLACED', 'CANCELLED', 'CUSTOMER')).toBe(true);
  });

  it('blocks customers from moving their own order forward', () => {
    expect(canTransitionOrder('PLACED', 'ACCEPTED', 'CUSTOMER')).toBe(false);
    expect(canTransitionOrder('PREPARING', 'CANCELLED', 'CUSTOMER')).toBe(false);
  });

  it('only riders complete deliveries and nothing leaves a terminal state', () => {
    expect(canTransitionOrder('OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_PARTNER')).toBe(true);
    expect(canTransitionOrder('OUT_FOR_DELIVERY', 'DELIVERED', 'RETAILER')).toBe(false);
    expect(canTransitionOrder('DELIVERED', 'CANCELLED', 'SUPER_ADMIN')).toBe(false);
    expect(canTransitionOrder('CANCELLED', 'PLACED')).toBe(false);
  });

  it('cannot skip steps', () => {
    expect(canTransitionOrder('PLACED', 'PACKED', 'RETAILER')).toBe(false);
    expect(canTransitionOrder('ACCEPTED', 'DELIVERED', 'SUPER_ADMIN')).toBe(false);
  });
});

describe('payment state machine', () => {
  it('allows verification, disputes and admin reversal', () => {
    expect(canTransitionPayment('AWAITING_VERIFICATION', 'VERIFIED')).toBe(true);
    expect(canTransitionPayment('VERIFIED', 'AWAITING_VERIFICATION')).toBe(true);
    expect(canTransitionPayment('REFUNDED', 'VERIFIED')).toBe(false);
  });
});

describe('geo & ETA', () => {
  it('measures Gadag to Nargund at roughly 40 km', () => {
    const d = haversineKm({ lat: 15.431, lng: 75.635 }, { lat: 15.723, lng: 75.383 });
    expect(d).toBeGreaterThan(38);
    expect(d).toBeLessThan(45);
  });

  it('grows the ETA with queue length and when no riders are free', () => {
    const base = { distanceKm: 2, prepMinutes: 8, queueLength: 0, capacityPerHour: 30, availableRiders: 3 };
    const busy = estimateEtaMinutes({ ...base, queueLength: 15 });
    const noRiders = estimateEtaMinutes({ ...base, availableRiders: 0 });
    expect(busy).toBeGreaterThan(estimateEtaMinutes(base));
    expect(noRiders).toBeGreaterThan(estimateEtaMinutes(base));
    expect(estimateEtaMinutes(base)).toBeGreaterThanOrEqual(10);
  });
});

describe('request schemas', () => {
  it('normalises Indian phone numbers', () => {
    expect(indianPhone.parse('98450 12345')).toBe('+919845012345');
    expect(() => indianPhone.parse('12345')).toThrow();
  });

  it('refuses the online gateway until it is configured', () => {
    const base = {
      cartId: crypto.randomUUID(),
      addressId: crypto.randomUUID(),
      idempotencyKey: crypto.randomUUID(),
      expectedTotalPaise: 10000,
    };
    expect(checkoutSchema.safeParse({ ...base, paymentType: 'UPI_QR' }).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...base, paymentType: 'GATEWAY' }).success).toBe(false);
  });

  it('requires the merchant-side confirmation tick for manual payment verification', () => {
    const base = { amountReceivedPaise: 1000, idempotencyKey: crypto.randomUUID() };
    expect(verifyPaymentSchema.safeParse({ ...base, merchantSideConfirmed: true }).success).toBe(true);
    expect(verifyPaymentSchema.safeParse({ ...base, merchantSideConfirmed: false }).success).toBe(false);
    expect(verifyPaymentSchema.safeParse(base).success).toBe(false);
  });
});
