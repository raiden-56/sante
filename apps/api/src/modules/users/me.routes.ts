import { Router } from 'express';
import { z } from 'zod';
import { notificationPrefsSchema, paginationQuery, profileUpdateSchema } from '@santhe/shared';
import { env } from '../../config/env.js';
import { auth, requireAuth } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, paged, query } from '../../lib/http.js';
import { pushEnabled } from '../../integrations/push.js';
import { buildAuthUser } from '../auth/session.service.js';
import { addressRouter } from './address.routes.js';
import {
  deletePasskey,
  getPrefs,
  listMyPayments,
  listNotifications,
  listPasskeys,
  listSessions,
  markRead,
  renamePasskey,
  revokeOtherSessions,
  revokeSession,
  savePrefs,
  subscribePush,
  unreadCount,
  unsubscribePush,
  updateProfile,
} from './me.service.js';

/** The signed-in user's own account. Everything here is scoped to auth(req).userId. */
export const meRouter = Router();
meRouter.use(requireAuth);

const idParam = z.object({ id: z.string().uuid() });
const notificationsQuery = paginationQuery.extend({ unread: z.enum(['true', 'false']).optional() });
type PageQ = z.infer<typeof paginationQuery>;
type NotificationsQ = z.infer<typeof notificationsQuery>;

// ── Profile ──

meRouter.get('/', async (req, res) => {
  ok(res, await buildAuthUser(auth(req).userId));
});

meRouter.patch('/', validate({ body: profileUpdateSchema }), async (req, res) => {
  const ctx = auth(req);
  await updateProfile(ctx.userId, req.body, req);
  ok(res, await buildAuthUser(ctx.userId));
});

meRouter.use('/addresses', addressRouter);

// ── Sessions / devices ──

meRouter.get('/sessions', async (req, res) => {
  const ctx = auth(req);
  ok(res, await listSessions(ctx.userId, ctx.sessionId));
});

meRouter.post('/sessions/revoke-others', async (req, res) => {
  const ctx = auth(req);
  ok(res, { revoked: await revokeOtherSessions(ctx.userId, ctx.sessionId, req) });
});

meRouter.delete('/sessions/:id', validate({ params: idParam }), async (req, res) => {
  const ctx = auth(req);
  await revokeSession(ctx.userId, req.params.id as string, req);
  ok(res, { revoked: true, current: req.params.id === ctx.sessionId });
});

// ── Passkeys ──

meRouter.get('/passkeys', async (req, res) => {
  ok(res, await listPasskeys(auth(req).userId));
});

meRouter.patch(
  '/passkeys/:id',
  validate({ params: idParam, body: z.object({ nickname: z.string().trim().max(40) }) }),
  async (req, res) => {
    ok(res, await renamePasskey(auth(req).userId, req.params.id as string, req.body.nickname, req));
  },
);

meRouter.delete('/passkeys/:id', validate({ params: idParam }), async (req, res) => {
  await deletePasskey(auth(req).userId, req.params.id as string, req);
  ok(res, { deleted: true });
});

// ── Notifications ──

meRouter.get('/notifications', validate({ query: notificationsQuery }), async (req, res) => {
  const q = query<NotificationsQ>(req);
  const { data, total } = await listNotifications(auth(req).userId, q.page, q.pageSize, q.unread === 'true');
  paged(res, data, q.page, q.pageSize, total);
});

meRouter.get('/notifications/unread-count', async (req, res) => {
  ok(res, { count: await unreadCount(auth(req).userId) });
});

meRouter.post(
  '/notifications/read',
  validate({ body: z.object({ ids: z.array(z.string().uuid()).max(200).optional() }) }),
  async (req, res) => {
    ok(res, { updated: await markRead(auth(req).userId, req.body.ids) });
  },
);

meRouter.get('/notification-preferences', async (req, res) => {
  ok(res, await getPrefs(auth(req).userId));
});

meRouter.put('/notification-preferences', validate({ body: notificationPrefsSchema }), async (req, res) => {
  ok(res, await savePrefs(auth(req).userId, req.body));
});

// ── Web push ──

meRouter.get('/push/public-key', (_req, res) => {
  ok(res, { enabled: pushEnabled, publicKey: pushEnabled ? env.VAPID_PUBLIC_KEY : null });
});

const pushSubscription = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

meRouter.post('/push/subscribe', validate({ body: pushSubscription }), async (req, res) => {
  await subscribePush(auth(req).userId, req.body);
  ok(res, { subscribed: true }, 201);
});

meRouter.delete('/push/subscribe', validate({ body: z.object({ endpoint: z.string().url().max(1000) }) }), async (req, res) => {
  ok(res, { removed: await unsubscribePush(auth(req).userId, req.body.endpoint) });
});

// ── Payments ──

meRouter.get('/payments', validate({ query: paginationQuery }), async (req, res) => {
  const q = query<PageQ>(req);
  const { data, total } = await listMyPayments(auth(req).userId, q.page, q.pageSize);
  paged(res, data, q.page, q.pageSize, total);
});
