import { z } from 'zod';
import type { Request } from 'express';
import { paginationQuery } from '@santhe/shared';
import { resolveRange } from './admin.utils.js';

/** Shared request schemas for the admin sub-routers. */

export const idParam = z.object({ id: z.string().uuid() });
export const userIdParam = z.object({ userId: z.string().uuid() });

/** `from` / `to` accept ISO timestamps or YYYY-MM-DD (IST calendar day; `to` includes the whole day). */
export const rangeQuery = z.object({
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
});
export type RangeQuery = z.infer<typeof rangeQuery>;

export const pagedRangeQuery = paginationQuery.merge(rangeQuery);

/** Body for destructive actions that must record why. */
export const reasonBody = z.object({ reason: z.string().trim().min(5, 'Give a reason (at least 5 characters)').max(500) });

export const activeBody = z.object({ isActive: z.boolean(), reason: z.string().trim().max(500).optional() });

export const rangeOf = (q: RangeQuery) => resolveRange(q.from, q.to);

/** Optional range: only applied when either bound is present. */
export function optionalRange(q: RangeQuery): { gte?: Date; lt?: Date } | undefined {
  if (!q.from && !q.to) return undefined;
  const r = resolveRange(q.from, q.to, new Date(), 3650);
  return { gte: r.from, lt: r.to };
}

export const boolQuery = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional();

export const param = (req: Request, name: string) => req.params[name] as string;
