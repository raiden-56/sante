import type { Prisma } from '@prisma/client';
import type { TicketDTO } from '@santhe/shared';

/** Pure mappers for support tickets (no database access, unit tested). */

type TicketShape = Prisma.SupportTicketGetPayload<{
  include: {
    user: { select: { id: true; fullName: true; phone: true } };
    order: { select: { id: true; orderNumber: true; shopId: true; warehouseId: true; status: true; customerId: true } };
    messages: { include: { author: { select: { fullName: true } } } };
  };
}>;

export interface AuthorContext {
  roles: string[];
  shopIds: string[];
  isRider: boolean;
}

/** Customer-facing shape: internal notes are removed unless `includeInternal`. */
export function toTicketDTO(t: TicketShape, includeInternal = false): TicketDTO {
  return {
    id: t.id,
    ticketNumber: t.ticketNumber,
    category: t.category,
    subject: t.subject,
    description: t.description,
    status: t.status,
    orderNumber: t.order?.orderNumber ?? null,
    userName: t.user.fullName,
    attachments: t.attachments,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    messages: t.messages
      .filter((m) => includeInternal || !m.isInternal)
      .map((m) => ({
        id: m.id,
        authorName: m.author.fullName,
        authorRole: m.authorRole,
        body: m.body,
        attachments: m.attachments,
        isInternal: m.isInternal,
        createdAt: m.createdAt.toISOString(),
      })),
  };
}

/** Admin shape: everything plus assignment and linkage. */
export function toAdminTicket(t: TicketShape & { assignedTo?: { id: string; fullName: string } | null }) {
  return {
    ...toTicketDTO(t, true),
    userId: t.user.id,
    userPhone: t.user.phone,
    orderId: t.order?.id ?? null,
    orderStatus: t.order?.status ?? null,
    assignedToId: t.assignedToId,
    assignedToName: t.assignedTo?.fullName ?? null,
    resolvedAt: t.resolvedAt ? t.resolvedAt.toISOString() : null,
  };
}

/** The role label stored on a message, from the author's relation to the ticket. */
export function authorRoleFor(ctx: AuthorContext, asAgent: boolean): string {
  if (asAgent) return ctx.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN' : 'SUPPORT_AGENT';
  if (ctx.shopIds.length) return 'RETAILER';
  if (ctx.isRider) return 'DELIVERY_PARTNER';
  return 'CUSTOMER';
}

/** Categories that can be raised without an order (everything else is about a specific order). */
export const ORDERLESS_CATEGORIES = ['ACCOUNT_ISSUE', 'OTHER', 'PAYMENT_ISSUE'] as const;
export const ticketNeedsOrder = (category: string) => !(ORDERLESS_CATEGORIES as readonly string[]).includes(category);
