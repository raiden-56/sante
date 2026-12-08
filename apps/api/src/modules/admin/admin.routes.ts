import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { dashboardRouter } from './dashboard.routes.js';
import { usersRouter } from './users.routes.js';
import { shopsRouter } from './shops.routes.js';
import { warehousesRouter } from './warehouses.routes.js';
import { ridersRouter } from './riders.routes.js';
import { catalogRouter } from './catalog.routes.js';
import { ordersRouter } from './orders.routes.js';
import { paymentsRouter } from './payments.routes.js';
import { settlementsRouter } from './settlements.routes.js';
import { marketingRouter } from './marketing.routes.js';
import { zonesRouter } from './zones.routes.js';
import { platformRouter } from './platform.routes.js';

/**
 * Super admin console API, mounted at /api/v1/admin.
 * Every route requires sign-in plus a specific permission (see each sub-router); permissions are loaded
 * from the database per request, so role changes apply immediately. Every mutation writes an audit row
 * with before/after inside its transaction. Endpoint reference: docs/api/admin.md.
 */
export const adminRouter = Router();
adminRouter.use(requireAuth);

adminRouter.use(dashboardRouter); //   /dashboard, /analytics, /approvals/counts
adminRouter.use(usersRouter); //       /users, /roles, /permissions
adminRouter.use(shopsRouter); //       /shops, /merchant-qrs
adminRouter.use(warehousesRouter); //  /warehouses (+ staff)
adminRouter.use(ridersRouter); //      /riders
adminRouter.use(catalogRouter); //     /categories, /brands, /products
adminRouter.use(ordersRouter); //      /orders
adminRouter.use(paymentsRouter); //    /payments, /refunds
adminRouter.use(settlementsRouter); // /settlements
adminRouter.use(marketingRouter); //   /coupons, /promotions
adminRouter.use(zonesRouter); //       /locations, /zones
adminRouter.use(platformRouter); //    /notifications, /settings, /audit-logs
