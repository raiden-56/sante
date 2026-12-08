import { Router } from 'express';
import { authRouter } from './modules/auth/auth.routes.js';
import { meRouter } from './modules/users/me.routes.js';
import { locationsRouter } from './modules/locations/locations.routes.js';
import { catalogRouter } from './modules/catalog/catalog.routes.js';
import { cartRouter } from './modules/cart/cart.routes.js';
import { orderRouter } from './modules/orders/order.routes.js';
import { orderPaymentRouter } from './modules/payments/payment.routes.js';
import { deliveryRouter } from './modules/delivery/delivery.routes.js';
import { retailerRouter } from './modules/retailers/retailer.routes.js';
import { warehouseRouter } from './modules/warehouses/warehouse.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { supportRouter } from './modules/support/support.routes.js';
import { reviewRouter } from './modules/reviews/review.routes.js';
import { uploadRouter } from './modules/uploads/upload.routes.js';

/** Every module router, mounted under /api/v1. */
export const apiRouter = Router();

apiRouter.use('/auth', authRouter);
apiRouter.use('/me', meRouter);
apiRouter.use('/locations', locationsRouter);
apiRouter.use('/catalog', catalogRouter);
apiRouter.use('/cart', cartRouter);
apiRouter.use('/orders/:id/payment', orderPaymentRouter);
apiRouter.use('/orders', orderRouter);
apiRouter.use('/delivery', deliveryRouter);
apiRouter.use('/retailer', retailerRouter);
apiRouter.use('/warehouses', warehouseRouter);
apiRouter.use('/admin', adminRouter);
apiRouter.use('/support', supportRouter);
apiRouter.use('/reviews', reviewRouter);
apiRouter.use('/uploads', uploadRouter);
