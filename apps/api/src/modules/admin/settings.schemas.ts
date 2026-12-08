import { z } from 'zod';
import { allocationRulesSchema, indianPhone } from '@santhe/shared';
import type { SettingsShape } from '../../lib/settings.js';

/**
 * One validation schema per AppSetting key. PUT /admin/settings/:key accepts only known keys and
 * stores the full validated object (the API merges stored values over SETTING_DEFAULTS on read).
 */
export const SETTING_SCHEMAS: { [K in keyof SettingsShape]: z.ZodType<SettingsShape[K], z.ZodTypeDef, unknown> } = {
  pricing: z.object({
    pricesIncludeTax: z.boolean(),
    includedKm: z.number().min(0).max(20),
  }),
  'allocation.rules': allocationRulesSchema,
  'inventory.reservation': z.object({ policy: z.enum(['ON_PLACE', 'ON_ACCEPT']) }),
  'orders.cancellation': z.object({
    customerCancellableStatuses: z
      .array(z.enum(['PLACED', 'ACCEPTED', 'PREPARING']))
      .min(1, 'Customers must be able to cancel at least placed orders')
      .refine((v) => v.includes('PLACED'), 'Placed orders must stay cancellable')
      .transform((v) => [...new Set(v)]),
    autoRejectAfterMinutes: z.number().int().min(2).max(240),
  }),
  'delivery.earnings': z.object({
    basePaise: z.number().int().min(0).max(100_000),
    perKmPaise: z.number().int().min(0).max(10_000),
    includedKm: z.number().min(0).max(20),
  }),
  'payments.cod': z.object({
    enabled: z.boolean(),
    maxOrderPaise: z.number().int().min(10_000).max(10_000_000),
  }),
  'app.general': z.object({
    supportPhone: indianPhone,
    supportEmail: z.string().trim().toLowerCase().email(),
    maintenanceMode: z.boolean(),
  }),
};

export const SETTING_DESCRIPTIONS: Record<keyof SettingsShape, string> = {
  pricing: 'Whether catalogue prices include GST, and the distance included in the base delivery fee.',
  'allocation.rules': 'How offers are ranked for customers (strategy, max distance), reservation timeout and automatic rider assignment.',
  'inventory.reservation': 'When stock is reserved: when the order is placed (default) or when the store accepts it.',
  'orders.cancellation': 'Order statuses customers may cancel from, and how long a store has to accept before the order is auto-rejected.',
  'delivery.earnings': 'Rider payout per delivery: base amount, per-km rate and the distance included in the base.',
  'payments.cod': 'Cash on delivery availability and the maximum order value allowed for cash.',
  'app.general': 'Support contact shown to users, and maintenance mode.',
};

export const isSettingKey = (k: string): k is keyof SettingsShape => Object.prototype.hasOwnProperty.call(SETTING_SCHEMAS, k);
