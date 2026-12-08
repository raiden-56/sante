import { describe, expect, it } from 'vitest';
import { SETTING_DEFAULTS } from '../../src/lib/settings.js';
import { SETTING_DESCRIPTIONS, SETTING_SCHEMAS, isSettingKey } from '../../src/modules/admin/settings.schemas.js';

describe('admin settings schemas', () => {
  it('has a schema and description for every default key, and accepts every default value', () => {
    for (const key of Object.keys(SETTING_DEFAULTS) as Array<keyof typeof SETTING_DEFAULTS>) {
      expect(isSettingKey(key)).toBe(true);
      expect(SETTING_DESCRIPTIONS[key]).toBeTruthy();
      const parsed = SETTING_SCHEMAS[key].safeParse(SETTING_DEFAULTS[key]);
      expect(parsed.success, `${key}: ${parsed.success ? '' : JSON.stringify(parsed.error.flatten())}`).toBe(true);
    }
  });

  it('rejects unknown keys', () => {
    expect(isSettingKey('feature.secret')).toBe(false);
    expect(isSettingKey('__proto__')).toBe(false);
  });

  it('validates allocation rules with the shared schema', () => {
    const s = SETTING_SCHEMAS['allocation.rules'];
    expect(s.safeParse({ strategy: 'NEAREST', maxDistanceKm: 10, reservationTimeoutMinutes: 30, autoAssignRiders: false }).success).toBe(true);
    expect(s.safeParse({ strategy: 'CHEAPEST', maxDistanceKm: 10, reservationTimeoutMinutes: 30, autoAssignRiders: false }).success).toBe(false);
    expect(s.safeParse({ strategy: 'NEAREST', maxDistanceKm: 500, reservationTimeoutMinutes: 30, autoAssignRiders: false }).success).toBe(false);
  });

  it('keeps PLACED orders cancellable and bounds the auto-reject window', () => {
    const s = SETTING_SCHEMAS['orders.cancellation'];
    expect(s.safeParse({ customerCancellableStatuses: ['ACCEPTED'], autoRejectAfterMinutes: 10 }).success).toBe(false);
    expect(s.safeParse({ customerCancellableStatuses: ['PLACED', 'DELIVERED'], autoRejectAfterMinutes: 10 }).success).toBe(false);
    expect(s.safeParse({ customerCancellableStatuses: ['PLACED'], autoRejectAfterMinutes: 1 }).success).toBe(false);
    const ok = s.safeParse({ customerCancellableStatuses: ['PLACED', 'PLACED', 'ACCEPTED'], autoRejectAfterMinutes: 15 });
    expect(ok.success && ok.data.customerCancellableStatuses).toEqual(['PLACED', 'ACCEPTED']);
  });

  it('validates money settings as integer paise', () => {
    expect(SETTING_SCHEMAS['payments.cod'].safeParse({ enabled: true, maxOrderPaise: 150000.5 }).success).toBe(false);
    expect(SETTING_SCHEMAS['delivery.earnings'].safeParse({ basePaise: 3500, perKmPaise: 700, includedKm: 2.5 }).success).toBe(true);
    expect(SETTING_SCHEMAS['delivery.earnings'].safeParse({ basePaise: -1, perKmPaise: 700, includedKm: 2 }).success).toBe(false);
  });

  it('normalises the support phone to +91', () => {
    const r = SETTING_SCHEMAS['app.general'].safeParse({ supportPhone: '98450 12345', supportEmail: 'Help@Santhe.in', maintenanceMode: false });
    expect(r.success && r.data).toEqual({ supportPhone: '+919845012345', supportEmail: 'help@santhe.in', maintenanceMode: false });
  });
});
