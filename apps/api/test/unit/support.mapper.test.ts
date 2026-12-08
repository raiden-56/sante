import { describe, expect, it } from 'vitest';
import { authorRoleFor, ticketNeedsOrder, toAdminTicket, toTicketDTO } from '../../src/modules/support/support.mapper.js';

const at = new Date('2026-12-01T05:00:00Z');
const ticket = {
  id: 't1',
  ticketNumber: 'TKABC12',
  userId: 'u1',
  orderId: 'o1',
  category: 'MISSING_PRODUCT' as const,
  subject: 'Item missing',
  description: 'One packet of dal missing from the bag',
  attachments: ['/uploads/tickets/a.webp'],
  status: 'IN_PROGRESS' as const,
  assignedToId: 'agent1',
  resolvedAt: null,
  createdAt: at,
  updatedAt: at,
  user: { id: 'u1', fullName: 'Asha Kulkarni', phone: '+919900000010' },
  order: { id: 'o1', orderNumber: 'SN261201ABC', shopId: 's1', warehouseId: null, status: 'DELIVERED' as const, customerId: 'u1' },
  messages: [
    { id: 'm1', ticketId: 't1', authorId: 'agent1', authorRole: 'SUPPORT_AGENT', body: 'Sorry! Checking with the store.', attachments: [], isInternal: false, createdAt: at, author: { fullName: 'Kiran' } },
    { id: 'm2', ticketId: 't1', authorId: 'agent1', authorRole: 'SUPPORT_AGENT', body: 'Store admits short-pick.', attachments: [], isInternal: true, createdAt: at, author: { fullName: 'Kiran' } },
  ],
};

describe('support ticket mapping', () => {
  it('hides internal notes from the customer view', () => {
    const dto = toTicketDTO(ticket);
    expect(dto.messages.map((m) => m.id)).toEqual(['m1']);
    expect(dto.orderNumber).toBe('SN261201ABC');
    expect(dto.userName).toBe('Asha Kulkarni');
  });

  it('shows internal notes and assignment to agents', () => {
    const dto = toAdminTicket({ ...ticket, assignedTo: { id: 'agent1', fullName: 'Kiran Hiremath' } });
    expect(dto.messages).toHaveLength(2);
    expect(dto.assignedToName).toBe('Kiran Hiremath');
    expect(dto.orderId).toBe('o1');
  });

  it('labels message authors by their relation', () => {
    expect(authorRoleFor({ roles: ['SUPER_ADMIN'], shopIds: [], isRider: false }, true)).toBe('SUPER_ADMIN');
    expect(authorRoleFor({ roles: ['SUPPORT_AGENT'], shopIds: [], isRider: false }, true)).toBe('SUPPORT_AGENT');
    expect(authorRoleFor({ roles: ['RETAILER'], shopIds: ['s1'], isRider: false }, false)).toBe('RETAILER');
    expect(authorRoleFor({ roles: ['DELIVERY_PARTNER'], shopIds: [], isRider: true }, false)).toBe('DELIVERY_PARTNER');
    expect(authorRoleFor({ roles: ['CUSTOMER'], shopIds: [], isRider: false }, false)).toBe('CUSTOMER');
  });

  it('requires an order for order-related categories only', () => {
    expect(ticketNeedsOrder('MISSING_PRODUCT')).toBe(true);
    expect(ticketNeedsOrder('DELIVERY_DELAY')).toBe(true);
    expect(ticketNeedsOrder('ACCOUNT_ISSUE')).toBe(false);
    expect(ticketNeedsOrder('PAYMENT_ISSUE')).toBe(false);
    expect(ticketNeedsOrder('OTHER')).toBe(false);
  });
});
