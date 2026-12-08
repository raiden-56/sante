import { Router } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  assignmentResponseSchema,
  deliveryOtpSchema,
  riderLocationSchema,
  riderRegistrationSchema,
} from '@santhe/shared';
import { auth, requireAuth, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { authLimiter } from '../../middleware/rateLimit.js';
import { ok, query } from '../../lib/http.js';
import { prisma } from '../../lib/prisma.js';
import { conflict } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { adminRecipients, notify } from '../notifications/notify.js';
import {
  completeDelivery,
  confirmPickup,
  earnings,
  getMyAssignment,
  listMyAssignments,
  respondToAssignment,
  setAvailability,
  startTrip,
  updateLocation,
} from './delivery.service.js';

export const deliveryRouter = Router();
deliveryRouter.use(requireAuth);

/** Any signed-in user can apply to become a delivery partner; admin approval grants the role. */
deliveryRouter.post('/register', validate({ body: riderRegistrationSchema }), async (req, res) => {
  const ctx = auth(req);
  const existing = await prisma.deliveryPartner.findUnique({ where: { userId: ctx.userId } });
  if (existing && existing.status !== 'REJECTED') throw conflict('You have already applied', 'ALREADY_APPLIED');
  const data = { ...req.body, status: 'PENDING' as const, rejectionReason: null };
  const dp = existing
    ? await prisma.deliveryPartner.update({ where: { userId: ctx.userId }, data })
    : await prisma.deliveryPartner.create({ data: { ...data, userId: ctx.userId } });
  await audit({ req, action: 'RIDER_APPLIED', entityType: 'DeliveryPartner', entityId: ctx.userId });
  void adminRecipients().then((ids) => notify(ids, 'RETAILER_APPROVAL', 'New delivery partner application', `${ctx.fullName} applied (${dp.vehicleNumber}).`, { url: '/admin/riders' }));
  ok(res, dp, 201);
});

deliveryRouter.get('/me', async (req, res) => {
  const dp = await prisma.deliveryPartner.findUnique({ where: { userId: auth(req).userId }, include: { homeZone: { select: { name: true } } } });
  ok(res, dp);
});

const rider = requirePermission(PERMISSIONS.DELIVERY_TASK_MANAGE_OWN);
const idParam = z.object({ id: z.string().uuid() });

deliveryRouter.patch('/availability', rider, validate({ body: z.object({ isOnline: z.boolean() }) }), async (req, res) => {
  ok(res, await setAvailability(auth(req), req.body.isOnline));
});

deliveryRouter.post('/location', rider, validate({ body: riderLocationSchema }), async (req, res) => {
  await updateLocation(auth(req), req.body.lat, req.body.lng);
  ok(res, { ok: true });
});

deliveryRouter.get('/assignments', rider, validate({ query: z.object({ scope: z.enum(['active', 'history']).default('active') }) }), async (req, res) => {
  ok(res, await listMyAssignments(auth(req), query<{ scope: 'active' | 'history' }>(req).scope));
});

deliveryRouter.get('/assignments/:id', rider, validate({ params: idParam }), async (req, res) => {
  ok(res, await getMyAssignment(auth(req), req.params.id as string));
});

deliveryRouter.post('/assignments/:id/respond', rider, validate({ params: idParam, body: assignmentResponseSchema }), async (req, res) => {
  ok(res, await respondToAssignment(auth(req), req.params.id as string, req.body.accept, req.body.reason, req));
});

deliveryRouter.post('/assignments/:id/pickup', rider, validate({ params: idParam }), async (req, res) => {
  ok(res, await confirmPickup(auth(req), req.params.id as string, req));
});

deliveryRouter.post('/assignments/:id/start', rider, validate({ params: idParam }), async (req, res) => {
  ok(res, await startTrip(auth(req), req.params.id as string, req));
});

deliveryRouter.post('/assignments/:id/complete', rider, authLimiter, validate({ params: idParam, body: deliveryOtpSchema }), async (req, res) => {
  ok(res, await completeDelivery(auth(req), req.params.id as string, req.body.otp, req));
});

deliveryRouter.get('/earnings', rider, async (req, res) => {
  ok(res, await earnings(auth(req)));
});
