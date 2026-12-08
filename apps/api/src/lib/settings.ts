import { DEFAULT_PRICING_SETTINGS, type PricingSettings } from '@santhe/shared';
import { prisma } from './prisma.js';

/**
 * Business rules live in the AppSetting table so admins change them without a deploy.
 * Defaults below are used only until an admin saves a value.
 */
export interface SettingsShape {
  'pricing': PricingSettings;
  'allocation.rules': {
    strategy: 'WAREHOUSE_FIRST' | 'NEAREST' | 'FASTEST' | 'RETAILER_FIRST';
    maxDistanceKm: number;
    reservationTimeoutMinutes: number;
    autoAssignRiders: boolean;
  };
  'inventory.reservation': { policy: 'ON_PLACE' | 'ON_ACCEPT' };
  'orders.cancellation': { customerCancellableStatuses: string[]; autoRejectAfterMinutes: number };
  'delivery.earnings': { basePaise: number; perKmPaise: number; includedKm: number };
  'payments.cod': { enabled: boolean; maxOrderPaise: number };
  'app.general': { supportPhone: string; supportEmail: string; maintenanceMode: boolean };
}

export const SETTING_DEFAULTS: SettingsShape = {
  'pricing': DEFAULT_PRICING_SETTINGS,
  'allocation.rules': { strategy: 'FASTEST', maxDistanceKm: 8, reservationTimeoutMinutes: 30, autoAssignRiders: true },
  'inventory.reservation': { policy: 'ON_PLACE' },
  'orders.cancellation': { customerCancellableStatuses: ['PLACED', 'ACCEPTED'], autoRejectAfterMinutes: 10 },
  'delivery.earnings': { basePaise: 3000, perKmPaise: 600, includedKm: 2 },
  'payments.cod': { enabled: true, maxOrderPaise: 200000 },
  'app.general': { supportPhone: '+918372000000', supportEmail: 'support@santhe.example', maintenanceMode: false },
};

const cache = new Map<string, { value: unknown; at: number }>();
const TTL_MS = 30_000;

export async function getSetting<K extends keyof SettingsShape>(key: K): Promise<SettingsShape[K]> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as SettingsShape[K];
  const row = await prisma.appSetting.findUnique({ where: { key } });
  const value = row ? ({ ...SETTING_DEFAULTS[key], ...(row.value as object) } as SettingsShape[K]) : SETTING_DEFAULTS[key];
  cache.set(key, { value, at: Date.now() });
  return value;
}

export function invalidateSetting(key?: string) {
  if (key) cache.delete(key);
  else cache.clear();
}
