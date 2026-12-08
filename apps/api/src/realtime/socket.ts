import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { webOrigins } from '../config/env.js';
import { loadAuthContext, verifyAccessToken, isAdmin } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';

let io: Server | null = null;

export function initSocket(server: HttpServer) {
  io = new Server(server, { cors: { origin: webOrigins, credentials: true }, path: '/socket.io' });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) return next(new Error('unauthorized'));
      const claims = verifyAccessToken(token);
      const ctx = await loadAuthContext(claims.sub, claims.sid);
      if (!ctx) return next(new Error('unauthorized'));
      socket.data.auth = ctx;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const ctx = socket.data.auth as Awaited<ReturnType<typeof loadAuthContext>> & object;
    void socket.join(`user:${ctx.userId}`);
    ctx.shopIds.forEach((id) => void socket.join(`shop:${id}`));
    ctx.warehouseIds.forEach((id) => void socket.join(`warehouse:${id}`));
    if (isAdmin(ctx) || ctx.roles.includes('SUPPORT_AGENT')) void socket.join('admin');
    if (ctx.isRider) void socket.join('riders');

    // Order rooms are joined on request, after an ownership check – a socket can only watch orders it may read.
    socket.on('order:watch', async (orderId: string, ack?: (ok: boolean) => void) => {
      const allowed = await canWatchOrder(ctx, orderId);
      if (allowed) void socket.join(`order:${orderId}`);
      ack?.(allowed);
    });
    socket.on('order:unwatch', (orderId: string) => void socket.leave(`order:${orderId}`));
  });

  logger.info('Socket.IO ready');
  return io;
}

async function canWatchOrder(ctx: { userId: string; shopIds: string[]; warehouseIds: string[]; roles: string[] }, orderId: string) {
  if (typeof orderId !== 'string') return false;
  if (ctx.roles.includes('SUPER_ADMIN') || ctx.roles.includes('SUPPORT_AGENT')) return true;
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { customerId: true, shopId: true, warehouseId: true, assignments: { where: { status: { in: ['ACCEPTED', 'PICKED_UP', 'DELIVERED'] } }, select: { partnerId: true } } },
  });
  if (!order) return false;
  return (
    order.customerId === ctx.userId ||
    (!!order.shopId && ctx.shopIds.includes(order.shopId)) ||
    (!!order.warehouseId && ctx.warehouseIds.includes(order.warehouseId)) ||
    order.assignments.some((a) => a.partnerId === ctx.userId)
  );
}

/** Emit helper that is a no-op when sockets are not initialised (tests, scripts). */
export function emit(rooms: string | string[], event: string, payload: unknown) {
  if (!io) return;
  const list = Array.isArray(rooms) ? rooms : [rooms];
  if (list.length === 0) return;
  io.to(list).emit(event, payload);
}
