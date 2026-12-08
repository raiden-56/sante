import { Router } from 'express';
import { PERMISSIONS } from '@santhe/shared';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, query } from '../../lib/http.js';
import { prisma } from '../../lib/prisma.js';
import { rangeOf, rangeQuery, type RangeQuery } from './admin.common.js';
import { analytics, dashboard } from './analytics.service.js';

export const dashboardRouter = Router();

/** KPIs + charts for the selected range (default: last 30 days). */
dashboardRouter.get('/dashboard', requirePermission(PERMISSIONS.ADMIN_DASHBOARD), validate({ query: rangeQuery }), async (req, res) => {
  ok(res, await dashboard(rangeOf(query<RangeQuery>(req))));
});

dashboardRouter.get('/analytics', requirePermission(PERMISSIONS.ADMIN_DASHBOARD), validate({ query: rangeQuery }), async (req, res) => {
  ok(res, await analytics(rangeOf(query<RangeQuery>(req))));
});

/** Counts for the Approvals nav badge. */
dashboardRouter.get(
  '/approvals/counts',
  requirePermission(PERMISSIONS.SHOP_APPROVE, PERMISSIONS.RIDER_MANAGE, PERMISSIONS.ADMIN_DASHBOARD),
  async (_req, res) => {
    const [shops, riders, merchantQrs, refunds, tickets] = await Promise.all([
      prisma.shop.count({ where: { status: 'PENDING', deletedAt: null } }),
      prisma.deliveryPartner.count({ where: { status: 'PENDING', deletedAt: null } }),
      prisma.paymentMethod.count({ where: { ownershipStatus: 'PENDING', deletedAt: null } }),
      prisma.refund.count({ where: { status: { in: ['REQUESTED', 'APPROVED'] } } }),
      prisma.supportTicket.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
    ]);
    ok(res, { shops, riders, merchantQrs, total: shops + riders + merchantQrs, openRefunds: refunds, openTickets: tickets });
  },
);
