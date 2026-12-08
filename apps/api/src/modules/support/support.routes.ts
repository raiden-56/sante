import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { PERMISSIONS, TICKET_CATEGORIES, TICKET_STATUSES, paginationQuery, ticketReplySchema, ticketSchema } from '@santhe/shared';
import { auth, requireAuth, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, pageArgs, paged, query } from '../../lib/http.js';
import { prisma, tx } from '../../lib/prisma.js';
import { notFound, unprocessable } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { notify } from '../notifications/notify.js';
import { addMessage, createTicket, loadTicket, ticketInclude, toAdminTicket, toTicketDTO } from './support.service.js';

/**
 * Support tickets, mounted at /api/v1/support.
 *  - Customers / riders / retailers: their own tickets (internal notes hidden). Reference: docs/api/support.md
 *  - Retailers: tickets about orders of their shops (/shop-tickets)
 *  - Agents & admins (ticket:manage): the queue under /admin/tickets
 */
export const supportRouter = Router();
supportRouter.use(requireAuth);

const idParam = z.object({ id: z.string().uuid() });
const listQuery = paginationQuery.extend({ status: z.enum(TICKET_STATUSES).optional() });
const publicReply = ticketReplySchema.omit({ isInternal: true, status: true });

const listInclude = {
  user: { select: { id: true, fullName: true, phone: true } },
  order: { select: { id: true, orderNumber: true, shopId: true, warehouseId: true, status: true, customerId: true } },
  messages: { where: { isInternal: false }, orderBy: { createdAt: 'desc' as const }, take: 1, include: { author: { select: { fullName: true } } } },
} satisfies Prisma.SupportTicketInclude;

// ── Own tickets (any signed-in user) ──

supportRouter.post('/tickets', validate({ body: ticketSchema }), async (req, res) => {
  const t = await createTicket(auth(req), req.body as z.infer<typeof ticketSchema>, req);
  ok(res, toTicketDTO(t), 201);
});

supportRouter.get('/tickets', validate({ query: listQuery }), async (req, res) => {
  const ctx = auth(req);
  const q = query<z.infer<typeof listQuery>>(req);
  const where: Prisma.SupportTicketWhereInput = { userId: ctx.userId };
  if (q.status) where.status = q.status;
  if (q.q) where.OR = [{ ticketNumber: { contains: q.q.toUpperCase() } }, { subject: { contains: q.q, mode: 'insensitive' } }];
  const [rows, total] = await Promise.all([
    prisma.supportTicket.findMany({ where, orderBy: { updatedAt: 'desc' }, include: listInclude, ...pageArgs(q.page, q.pageSize) }),
    prisma.supportTicket.count({ where }),
  ]);
  // List rows carry only the latest public message (for a preview line).
  paged(res, rows.map((t) => toTicketDTO(t)), q.page, q.pageSize, total);
});

async function ownTicket(userId: string, id: string) {
  const t = await loadTicket(id);
  if (t.userId !== userId) throw notFound('Ticket');
  return t;
}

supportRouter.get('/tickets/:id', validate({ params: idParam }), async (req, res) => {
  const t = await ownTicket(auth(req).userId, req.params.id as string);
  ok(res, toTicketDTO(t));
});

supportRouter.post('/tickets/:id/messages', validate({ params: idParam, body: publicReply }), async (req, res) => {
  const ctx = auth(req);
  const t = await ownTicket(ctx.userId, req.params.id as string);
  const updated = await addMessage(ctx, t, req.body as z.infer<typeof publicReply>, { asAgent: false, req });
  ok(res, toTicketDTO(updated), 201);
});

// ── Retailer: tickets about orders of my shops ──

function shopTicketWhere(shopIds: string[]): Prisma.SupportTicketWhereInput {
  return { order: { shopId: { in: shopIds } } };
}

supportRouter.get('/shop-tickets', validate({ query: listQuery }), async (req, res) => {
  const ctx = auth(req);
  const q = query<z.infer<typeof listQuery>>(req);
  if (!ctx.shopIds.length) return paged(res, [], q.page, q.pageSize, 0);
  const where: Prisma.SupportTicketWhereInput = shopTicketWhere(ctx.shopIds);
  if (q.status) where.status = q.status;
  if (q.q) where.OR = [{ ticketNumber: { contains: q.q.toUpperCase() } }, { order: { orderNumber: { contains: q.q.toUpperCase() } } }];
  const [rows, total] = await Promise.all([
    prisma.supportTicket.findMany({ where, orderBy: { updatedAt: 'desc' }, include: listInclude, ...pageArgs(q.page, q.pageSize) }),
    prisma.supportTicket.count({ where }),
  ]);
  paged(res, rows.map((t) => toTicketDTO(t)), q.page, q.pageSize, total);
});

async function shopTicket(shopIds: string[], id: string) {
  const t = await loadTicket(id);
  if (!t.order?.shopId || !shopIds.includes(t.order.shopId)) throw notFound('Ticket');
  return t;
}

supportRouter.get('/shop-tickets/:id', validate({ params: idParam }), async (req, res) => {
  const t = await shopTicket(auth(req).shopIds, req.params.id as string);
  ok(res, toTicketDTO(t));
});

supportRouter.post('/shop-tickets/:id/messages', validate({ params: idParam, body: publicReply }), async (req, res) => {
  const ctx = auth(req);
  const t = await shopTicket(ctx.shopIds, req.params.id as string);
  const updated = await addMessage(ctx, t, req.body as z.infer<typeof publicReply>, { asAgent: false, req });
  // The customer hears about the store's reply too.
  if (updated.userId !== ctx.userId) {
    void notify(updated.userId, 'TICKET_UPDATE', `Store replied on ${updated.ticketNumber}`, (req.body as { body: string }).body.slice(0, 140), { ticketId: updated.id, url: `/support/${updated.id}` });
  }
  ok(res, toTicketDTO(updated), 201);
});

// ── Agents / admins ──

const agent = requirePermission(PERMISSIONS.TICKET_MANAGE);
const adminInclude = ticketInclude;

/** SupportTicket.assignedToId has no relation in the schema, so assignee names are looked up separately. */
async function assigneeNames(ids: Array<string | null>) {
  const unique = [...new Set(ids.filter((v): v is string => !!v))];
  if (!unique.length) return new Map<string, { id: string; fullName: string }>();
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } });
  return new Map(users.map((u) => [u.id, u]));
}
async function withAssignee<T extends { assignedToId: string | null }>(t: T) {
  const names = await assigneeNames([t.assignedToId]);
  return { ...t, assignedTo: t.assignedToId ? names.get(t.assignedToId) ?? null : null };
}

const adminListQuery = paginationQuery.extend({
  status: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').filter(Boolean) : undefined))
    .pipe(z.array(z.enum(TICKET_STATUSES)).optional()),
  category: z.enum(TICKET_CATEGORIES).optional(),
  /** `me`, `unassigned`, or a user id. */
  assignee: z.union([z.enum(['me', 'unassigned']), z.string().uuid()]).optional(),
  orderId: z.string().uuid().optional(),
  userId: z.string().uuid().optional(),
});

supportRouter.get('/admin/tickets', agent, validate({ query: adminListQuery }), async (req, res) => {
  const ctx = auth(req);
  const q = query<z.infer<typeof adminListQuery>>(req);
  const where: Prisma.SupportTicketWhereInput = {};
  if (q.status?.length) where.status = { in: q.status };
  if (q.category) where.category = q.category;
  if (q.assignee === 'me') where.assignedToId = ctx.userId;
  else if (q.assignee === 'unassigned') where.assignedToId = null;
  else if (q.assignee) where.assignedToId = q.assignee;
  if (q.orderId) where.orderId = q.orderId;
  if (q.userId) where.userId = q.userId;
  if (q.q) {
    where.OR = [
      { ticketNumber: { contains: q.q.toUpperCase() } },
      { subject: { contains: q.q, mode: 'insensitive' } },
      { order: { orderNumber: { contains: q.q.toUpperCase() } } },
      { user: { fullName: { contains: q.q, mode: 'insensitive' } } },
      { user: { phone: { contains: q.q } } },
    ];
  }
  const [rows, total, counts] = await Promise.all([
    prisma.supportTicket.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }],
      include: listInclude,
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.supportTicket.count({ where }),
    prisma.supportTicket.groupBy({ by: ['status'], _count: true }),
  ]);
  const names = await assigneeNames(rows.map((r) => r.assignedToId));
  res.json({
    data: rows.map((t) => toAdminTicket({ ...t, assignedTo: t.assignedToId ? names.get(t.assignedToId) ?? null : null })),
    meta: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) },
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
  });
});

supportRouter.get('/admin/agents', agent, async (_req, res) => {
  const users = await prisma.user.findMany({
    where: { status: 'ACTIVE', deletedAt: null, roles: { some: { role: { permissions: { some: { permission: { code: PERMISSIONS.TICKET_MANAGE } } } } } } },
    select: { id: true, fullName: true, email: true },
    orderBy: { fullName: 'asc' },
  });
  ok(res, users.filter((u) => u.email !== 'system@santhe.internal').map((u) => ({ id: u.id, fullName: u.fullName })));
});

supportRouter.get('/admin/tickets/:id', agent, validate({ params: idParam }), async (req, res) => {
  const t = await prisma.supportTicket.findUnique({ where: { id: req.params.id as string }, include: adminInclude });
  if (!t) throw notFound('Ticket');
  ok(res, toAdminTicket(await withAssignee(t)));
});

const ticketPatch = z
  .object({ status: z.enum(TICKET_STATUSES).optional(), assignedToId: z.string().uuid().nullable().optional() })
  .refine((v) => v.status !== undefined || v.assignedToId !== undefined, { message: 'Nothing to update' });

supportRouter.patch('/admin/tickets/:id', agent, validate({ params: idParam, body: ticketPatch }), async (req, res) => {
  const id = req.params.id as string;
  const body = req.body as z.infer<typeof ticketPatch>;
  if (body.assignedToId) {
    const assignee = await prisma.user.findFirst({
      where: { id: body.assignedToId, status: 'ACTIVE', roles: { some: { role: { permissions: { some: { permission: { code: PERMISSIONS.TICKET_MANAGE } } } } } } },
    });
    if (!assignee) throw unprocessable('Tickets can only be assigned to support staff', 'INVALID_ASSIGNEE');
  }
  const { before, after } = await tx(async (db) => {
    const t = await db.supportTicket.findUnique({ where: { id } });
    if (!t) throw notFound('Ticket');
    const data: Prisma.SupportTicketUncheckedUpdateInput = {};
    if (body.assignedToId !== undefined) data.assignedToId = body.assignedToId;
    if (body.status && body.status !== t.status) {
      data.status = body.status;
      data.resolvedAt = body.status === 'RESOLVED' || body.status === 'CLOSED' ? new Date() : null;
    }
    const u = await db.supportTicket.update({ where: { id }, data, include: adminInclude });
    await audit(
      { req, action: 'TICKET_UPDATED', entityType: 'SupportTicket', entityId: id, before: { status: t.status, assignedToId: t.assignedToId }, after: { status: u.status, assignedToId: u.assignedToId } },
      db,
    );
    return { before: t, after: u };
  });
  if (after.status !== before.status) {
    void notify(after.userId, 'TICKET_UPDATE', `Ticket ${after.ticketNumber} is ${after.status.toLowerCase().replace(/_/g, ' ')}`, after.subject, { ticketId: id, url: `/support/${id}` });
  }
  if (body.assignedToId && body.assignedToId !== before.assignedToId && body.assignedToId !== auth(req).userId) {
    void notify(body.assignedToId, 'TICKET_UPDATE', `Ticket ${after.ticketNumber} assigned to you`, after.subject, { ticketId: id, url: `/admin/support/${id}` });
  }
  ok(res, toAdminTicket(await withAssignee(after)));
});

supportRouter.post('/admin/tickets/:id/messages', agent, validate({ params: idParam, body: ticketReplySchema }), async (req, res) => {
  const ctx = auth(req);
  const t = await loadTicket(req.params.id as string);
  await addMessage(ctx, t, req.body as z.infer<typeof ticketReplySchema>, { asAgent: true, req });
  const fresh = await prisma.supportTicket.findUniqueOrThrow({ where: { id: t.id }, include: adminInclude });
  ok(res, toAdminTicket(await withAssignee(fresh)), 201);
});
