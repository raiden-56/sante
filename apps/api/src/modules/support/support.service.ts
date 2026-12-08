import type { Request } from 'express';
import { Prisma, type TicketStatus } from '@prisma/client';
import { prisma, tx } from '../../lib/prisma.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { randomCode } from '../../lib/http.js';
import { logger } from '../../lib/logger.js';
import type { AuthContext } from '../../middleware/auth.js';
import { notify } from '../notifications/notify.js';
import { authorRoleFor, ticketNeedsOrder } from './support.mapper.js';

export { toAdminTicket, toTicketDTO } from './support.mapper.js';

export const ticketInclude = {
  user: { select: { id: true, fullName: true, phone: true } },
  order: { select: { id: true, orderNumber: true, shopId: true, warehouseId: true, status: true, customerId: true } },
  messages: { orderBy: { createdAt: 'asc' as const }, include: { author: { select: { fullName: true } } } },
} satisfies Prisma.SupportTicketInclude;

export type TicketFull = Prisma.SupportTicketGetPayload<{ include: typeof ticketInclude }>;

/**
 * Who may open a ticket about an order: the customer who placed it, a rider assigned to it
 * (issue reporting), or the owner of the shop that fulfils it. Anyone else gets a 404.
 */
export async function assertTicketOrderAccess(ctx: AuthContext, orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, customerId: true, shopId: true, assignments: { where: { partnerId: ctx.userId, status: { in: ['ACCEPTED', 'PICKED_UP', 'DELIVERED'] } }, select: { id: true } } },
  });
  if (!order) throw notFound('Order');
  const ok = order.customerId === ctx.userId || order.assignments.length > 0 || (!!order.shopId && ctx.shopIds.includes(order.shopId));
  if (!ok) throw notFound('Order');
  return order;
}

async function supportTeam(): Promise<string[]> {
  const rows = await prisma.userRole.findMany({ where: { role: { code: 'SUPPORT_AGENT' }, user: { status: 'ACTIVE', deletedAt: null } }, select: { userId: true } });
  return rows.map((r) => r.userId);
}

export async function createTicket(
  ctx: AuthContext,
  input: { orderId?: string | null; category: TicketFull['category']; subject: string; description: string; attachments: string[] },
  req?: Request,
) {
  if (input.orderId) await assertTicketOrderAccess(ctx, input.orderId);
  else if (ticketNeedsOrder(input.category)) {
    throw unprocessable('Choose the order this is about', 'ORDER_REQUIRED');
  }
  // Ticket numbers are short random codes; retry on the (very unlikely) unique collision.
  for (let attempt = 0; ; attempt++) {
    try {
      const t = await tx(async (db) => {
        const created = await db.supportTicket.create({
          data: {
            ticketNumber: randomCode('TK'),
            userId: ctx.userId,
            orderId: input.orderId ?? null,
            category: input.category,
            subject: input.subject,
            description: input.description,
            attachments: input.attachments,
          },
          include: ticketInclude,
        });
        await audit({ req, action: 'TICKET_CREATED', entityType: 'SupportTicket', entityId: created.id, after: { ticketNumber: created.ticketNumber, category: created.category, orderId: created.orderId } }, db);
        return created;
      });
      void supportTeam().then((ids) =>
        notify(ids, 'TICKET_UPDATE', `New ticket ${t.ticketNumber}`, `${t.user.fullName}: ${t.subject}`, { ticketId: t.id, url: `/admin/support/${t.id}` }),
      );
      return t;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && attempt < 3) continue;
      throw err;
    }
  }
}

export async function loadTicket(id: string) {
  const t = await prisma.supportTicket.findUnique({ where: { id }, include: ticketInclude });
  if (!t) throw notFound('Ticket');
  return t;
}

/** Adds a message. Public replies by staff and any status change notify the ticket owner. */
export async function addMessage(
  ctx: AuthContext,
  ticket: TicketFull,
  input: { body: string; attachments: string[]; isInternal?: boolean; status?: TicketStatus },
  opts: { asAgent: boolean; req?: Request },
) {
  if (ticket.status === 'CLOSED' && !opts.asAgent) throw conflict('This ticket is closed. Open a new ticket if you still need help.', 'TICKET_CLOSED');
  const isInternal = opts.asAgent ? !!input.isInternal : false;
  let nextStatus: TicketStatus | undefined = opts.asAgent ? input.status : undefined;
  // A customer/retailer reply re-opens a ticket that was waiting on them or marked resolved.
  if (!opts.asAgent && ['AWAITING_CUSTOMER', 'RESOLVED'].includes(ticket.status)) nextStatus = 'OPEN';

  const updated = await tx(async (db) => {
    await db.ticketMessage.create({
      data: { ticketId: ticket.id, authorId: ctx.userId, authorRole: authorRoleFor(ctx, opts.asAgent), body: input.body, attachments: input.attachments, isInternal },
    });
    const data: Prisma.SupportTicketUpdateInput = { updatedAt: new Date() };
    if (nextStatus && nextStatus !== ticket.status) {
      data.status = nextStatus;
      data.resolvedAt = nextStatus === 'RESOLVED' || nextStatus === 'CLOSED' ? new Date() : null;
    }
    // First agent to reply picks up an unassigned ticket.
    if (opts.asAgent && !ticket.assignedToId && !isInternal) data.assignedToId = ctx.userId;
    if (opts.asAgent && ticket.status === 'OPEN' && !nextStatus && !isInternal) data.status = 'IN_PROGRESS';
    await db.supportTicket.update({ where: { id: ticket.id }, data });
    await audit(
      {
        req: opts.req,
        action: isInternal ? 'TICKET_INTERNAL_NOTE' : 'TICKET_REPLIED',
        entityType: 'SupportTicket',
        entityId: ticket.id,
        before: { status: ticket.status },
        after: { status: (data.status as string | undefined) ?? ticket.status, isInternal },
      },
      db,
    );
    return db.supportTicket.findUniqueOrThrow({ where: { id: ticket.id }, include: ticketInclude });
  });

  const statusChanged = updated.status !== ticket.status;
  if (opts.asAgent && (!isInternal || statusChanged) && updated.userId !== ctx.userId) {
    const body = isInternal ? `Status: ${updated.status.toLowerCase().replace(/_/g, ' ')}` : input.body.slice(0, 140);
    void notify(updated.userId, 'TICKET_UPDATE', `Update on ticket ${updated.ticketNumber}`, body, { ticketId: updated.id, url: `/support/${updated.id}` });
  }
  if (!opts.asAgent) {
    const to = updated.assignedToId ? [updated.assignedToId] : await supportTeam().catch((err) => (logger.error({ err }, 'support team lookup failed'), []));
    void notify(to, 'TICKET_UPDATE', `Reply on ${updated.ticketNumber}`, `${ctx.fullName}: ${input.body.slice(0, 120)}`, { ticketId: updated.id, url: `/admin/support/${updated.id}` });
  }
  return updated;
}
