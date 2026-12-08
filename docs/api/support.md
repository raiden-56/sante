# Support API (`/api/v1/support`)

Tickets and conversations. Source: `apps/api/src/modules/support/`. Every route requires sign-in.
Responses use `TicketDTO` (`packages/shared/src/dto.ts`); other people's tickets answer **404**.

## Own tickets (customers, delivery partners, retailers)

| Method | Path | Purpose |
|---|---|---|
| POST | `/tickets` | `ticketSchema` `{ orderId?, category, subject, description, attachments[] (≤5 upload URLs, folder "tickets") }` → `201 TicketDTO` with a unique `ticketNumber` (`TK…`). `orderId` must be an order the caller placed, a delivery assigned to the caller (rider issue reporting: ACCEPTED / PICKED_UP / DELIVERED assignment), or an order of the caller's shop; otherwise 404. All categories except `ACCOUNT_ISSUE`, `OTHER` and `PAYMENT_ISSUE` require an order (`422 ORDER_REQUIRED`). Support agents are notified |
| GET | `/tickets?status&q` | Paged own tickets, newest activity first. List rows carry only the latest public message (preview) |
| GET | `/tickets/:id` | Own ticket with the conversation; **internal notes are never returned** |
| POST | `/tickets/:id/messages` | `{ body, attachments[] }` (no `isInternal` / `status`). Replying to a RESOLVED or AWAITING_CUSTOMER ticket re-opens it (OPEN). CLOSED → `409 TICKET_CLOSED`. Notifies the assignee (or the support team) |

## Retailers – tickets about orders of their shops

| Method | Path | Purpose |
|---|---|---|
| GET | `/shop-tickets?status&q` | Paged tickets linked to orders of the caller's shops (empty for non-retailers) |
| GET | `/shop-tickets/:id` | Ticket detail (internal notes hidden) |
| POST | `/shop-tickets/:id/messages` | Public reply `{ body, attachments[] }`; the customer is notified |

## Agents and admins (`ticket:manage`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/admin/tickets?status&category&assignee&orderId&userId&q` | Paged queue. `status` accepts a comma list; `assignee` = `me`, `unassigned` or a user id; `q` matches ticket number, subject, order number, customer name/phone. Response adds `counts { [status]: n }`. Rows add `userId, userPhone, orderId, orderStatus, assignedToId, assignedToName, resolvedAt` |
| GET | `/admin/agents` | Active users who can handle tickets `{ id, fullName }[]` (assignment dropdown) |
| GET | `/admin/tickets/:id` | Full ticket incl. internal notes |
| PATCH | `/admin/tickets/:id` | `{ status?, assignedToId? (null = unassign) }`. Assignee must hold `ticket:manage`. RESOLVED/CLOSED set `resolvedAt`. Status changes notify the customer (`TICKET_UPDATE`); a new assignee is notified |
| POST | `/admin/tickets/:id/messages` | `ticketReplySchema` `{ body, attachments[], isInternal, status? }`. Public replies notify the customer; internal notes do not (unless the status changes). The first public agent reply assigns an unassigned ticket to that agent and moves OPEN → IN_PROGRESS |

Every create / reply / status or assignment change writes an audit row (`TICKET_*`).
