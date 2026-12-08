import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS, customerPaymentReferenceSchema, reversePaymentSchema, verifyPaymentSchema } from '@santhe/shared';
import { auth, requireAuth, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { sensitiveLimiter } from '../../middleware/rateLimit.js';
import { ok } from '../../lib/http.js';
import { disputePayment, getPayment, reversePayment, submitCustomerReference, verifyPayment } from './payment.service.js';

/** Mounted at /orders/:id/payment */
export const orderPaymentRouter = Router({ mergeParams: true });
orderPaymentRouter.use(requireAuth);

const params = z.object({ id: z.string().uuid() });

orderPaymentRouter.get('/', validate({ params }), async (req, res) => {
  ok(res, await getPayment(auth(req), req.params.id as string));
});

/** Customer: "I have paid" (+ optional UTR). Informational – not a verification. */
orderPaymentRouter.post('/reference', validate({ params, body: customerPaymentReferenceSchema }), async (req, res) => {
  ok(res, await submitCustomerReference(auth(req), req.params.id as string, req.body.transactionRef, req));
});

/** Rider / merchant slide-to-confirm. */
orderPaymentRouter.post(
  '/verify',
  sensitiveLimiter,
  requirePermission(PERMISSIONS.PAYMENT_VERIFY),
  validate({ params, body: verifyPaymentSchema }),
  async (req, res) => {
    const result = await verifyPayment(auth(req), req.params.id as string, req.body, req);
    ok(res, result.payment, result.replayed ? 200 : 201);
  },
);

/** Admin reversal of a wrong confirmation (reason required, audited). */
orderPaymentRouter.post(
  '/reverse',
  sensitiveLimiter,
  requirePermission(PERMISSIONS.PAYMENT_REVERSE),
  validate({ params, body: reversePaymentSchema }),
  async (req, res) => {
    ok(res, await reversePayment(auth(req), req.params.id as string, req.body, req));
  },
);

orderPaymentRouter.post(
  '/dispute',
  validate({ params, body: z.object({ reason: z.string().trim().min(10).max(500), idempotencyKey: z.string().uuid() }) }),
  async (req, res) => {
    ok(res, await disputePayment(auth(req), req.params.id as string, req.body.reason, req.body.idempotencyKey, req));
  },
);
