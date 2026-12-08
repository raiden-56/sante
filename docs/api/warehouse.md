# Warehouse API (`/api/v1/warehouses`)

Source: `apps/api/src/modules/warehouses/` (`warehouse.routes.ts`, `warehouse.service.ts`, `purchase.service.ts`,
`warehouse.calc.ts`); listing/stock helpers are shared with the retailer module (`retailers/listing.service.ts`).
All routes require a bearer token. Every stock change goes through `inventory/stock.service.ts` (ledger rows).

Access: every `/:warehouseId/**` route runs `assertWarehouseAccess` (active `WarehouseStaff` row, or super admin);
other warehouses answer **404**. Permissions (seeded defaults):

| Permission | Manager | Staff |
|---|---|---|
| `warehouse-inventory:manage` | ✓ | – |
| `warehouse-order:manage` | ✓ | ✓ |
| `warehouse-purchase:manage` | ✓ | – |
| `warehouse-reports:read` | ✓ | – |

So `WAREHOUSE_STAFF` can only use order, pick-queue, dispatch, payments list and barcode lookup endpoints.

## General

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/mine` | any warehouse permission | Warehouses the caller works at (all for admins) with the caller's `position`. |
| GET | `/:warehouseId/dashboard` | reports or inventory | `ordersToday`, `ordersByStatusToday`, `ordersLastHour` vs `capacityPerHour` (`capacityUsedPct`), `lowStockCount`, `outOfStockCount`, `expiringIn7Days {batches, units}`, `expiredNotWrittenOff`, `damagedQty`, `pendingPurchaseOrders`, `draftPurchaseOrders`, `incomingTransfers`, 14-day `ordersSeries` / `deliveredSeries`. |
| GET | `/:warehouseId/staff` | reports or inventory | Read-only staff list. |

## Inventory (`warehouse-inventory:manage`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/:warehouseId/inventory?q&filter=low\|out\|unlisted\|listed&sort=name\|stock\|bin\|updated` | Same row shape as the retailer inventory plus `binLocation`, `damagedQty`. |
| PUT | `/:warehouseId/inventory` | `listingSchema` incl. `binLocation`; initial stock `INWARD`, later qty changes `ADJUSTMENT`; audited. |
| POST | `/:warehouseId/inventory/adjust` | `stockAdjustSchema` with optimistic `expectedVersion` (`409 STALE_VERSION`). |
| GET | `/:warehouseId/inventory/movements?variantId&type&from&to` | Paged ledger. |
| POST | `/:warehouseId/inventory/damaged` | `{ variantId, qty, reason }` → `DAMAGED` via `adjustStock` (available −qty, `damagedQty` +qty); audited. |
| GET | `/:warehouseId/inventory/damaged` | Paged `DAMAGED` ledger rows; extra top-level `byItem[]` (items with `damagedQty > 0`). |
| POST | `/:warehouseId/inventory/reconcile` | Stock count: `{ counts: [{variantId, countedQty}] }` → `ADJUSTMENT "Stock count"`, all-or-nothing. |
| GET | `/:warehouseId/lookup?barcode=` | inventory **or** order permission. Barcode or SKU → `{ variant, inventory }` (`inventory` null if not stocked here). 404 if unknown (shop-private products are never returned). |
| GET | `/:warehouseId/catalog-search?q` | inventory or purchase. Name/SKU/brand/Kannada search in the same `{ variant, inventory }` shape (paged). |

## Stock inward & batches (`warehouse-inventory:manage`)

| Method | Path | Purpose |
|---|---|---|
| POST | `/:warehouseId/inward` | `stockInwardSchema`. Per item: upsert `InventoryBatch` (unique warehouse+variant+batchNumber; existing batch is incremented), create the inventory row if missing (base price, listed), `adjustStock INWARD` with `batchId`. With `purchaseOrderId`: PO must belong to this warehouse and be `ORDERED`/`PARTIALLY_RECEIVED`; lines must be on the PO and not exceed the remaining qty (`422 PO_MISMATCH`); `receivedQty` and status (`PARTIALLY_RECEIVED`/`RECEIVED`) updated in the same transaction (optimistic on `updatedAt`). Supplier defaults to the PO's. `422 INVALID_DATES` if expiry ≤ mfg. → `201 { batches, units, purchaseOrderId }`. |
| GET | `/:warehouseId/batches?expiringWithinDays&expired&includeEmpty&q` | Batches with remaining stock, soonest expiry first, `daysToExpiry`, `isExpired`, supplier name. |
| POST | `/:warehouseId/batches/:batchId/expire` | Sets `remainingQty = 0` and removes `min(remaining, available)` as `EXPIRED` (with `batchId`). → `{ batchId, removedQty, remainingBefore }`. |

## Suppliers (global, `warehouse-purchase:manage`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/suppliers?q&includeInactive` | Paged, with PO count. |
| POST | `/suppliers` | `supplierSchema`; `409 DUPLICATE_SUPPLIER` on same name. Audited. |
| PUT | `/suppliers/:supplierId` | `supplierSchema` + optional `isActive`. Audited. |
| DELETE | `/suppliers/:supplierId` | Soft delete; `409 SUPPLIER_IN_USE` while it has open POs. |

## Purchase orders

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/:warehouseId/purchase-orders?status&open&q` | purchase or inventory | Paged, items enriched with product names, `orderedQty`/`receivedQty`. `open=true` → `ORDERED` + `PARTIALLY_RECEIVED`. |
| GET | `/:warehouseId/purchase-orders/:poId` | purchase or inventory | One PO. |
| POST | `/:warehouseId/purchase-orders` | purchase | `purchaseOrderSchema` → `DRAFT` with unique `PO-<WH>-<YYMMDD>-<nnn>`, `totalPaise = Σ qty × cost`. |
| PATCH | `/:warehouseId/purchase-orders/:poId/status` | purchase | `{ status: 'ORDERED' \| 'CANCELLED' }`. Allowed: `DRAFT→ORDERED`, `DRAFT/ORDERED→CANCELLED` (`409 INVALID_TRANSITION`). Receiving moves it further. |

## Transfers (`warehouse-inventory:manage`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/:warehouseId/transfers?direction=IN\|OUT&status` | Transfers in and out, with `direction`. |
| GET | `/:warehouseId/transfer-destinations` | Other active warehouses. |
| POST | `/:warehouseId/transfers` | `stockTransferSchema`; duplicate lines merged; status `IN_TRANSIT`; `TRANSFER_OUT` for every line in one transaction (`409 INSUFFICIENT_STOCK` rolls back all). Destination staff notified. |
| POST | `/transfers/:transferId/receive` | Destination staff only (else 404). `TRANSFER_IN` into the destination (rows created if missing, price copied from source). |
| POST | `/transfers/:transferId/cancel` | Source staff only. Returns stock to the source as `TRANSFER_IN "… cancelled – stock returned"`. |

## Orders, picking, dispatch, payments (`warehouse-order:manage`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/:warehouseId/orders` | `orderListQuery` + `statuses=` (comma list); paged `OrderSummaryDTO`, first names only. |
| GET | `/:warehouseId/orders/counts` | Active status counts. |
| GET | `/:warehouseId/pick-queue` | `PLACED`/`ACCEPTED`/`PREPARING` orders oldest first (max 50); `items[]` sorted by `binLocation` (natural order, unbinned last) with `sku`, `barcode`, `quantity`, `isUnavailable`. |
| GET | `/:warehouseId/dispatch` | `PACKED` / `RIDER_ASSIGNED` orders with `waitingMinutes` and the current assignment (rider name, vehicle; phone once accepted). |
| GET | `/:warehouseId/payments?status` | UPI payments awaiting verification for this warehouse's orders. |

Transitions, item marking, rider requests and payment confirmation use the order module
(`/orders/:id/transition`, `/orders/:id/items`, `/orders/:id/request-rider`, `/orders/:id/payment/verify`).
Note: the seeded `WAREHOUSE_STAFF` role has no `payment:verify`, so only managers can confirm UPI payments
unless an admin adds that permission to the role.

## Merchant QR (role `WAREHOUSE_MANAGER` or super admin)

`GET/POST /:warehouseId/qrs`, `PATCH /:warehouseId/qrs/:qrId {isActive}`, `DELETE /:warehouseId/qrs/:qrId` –
same behaviour as the retailer QR endpoints (`PENDING` until an admin verifies ownership, admins notified, audited).

## Reports (`warehouse-reports:read`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/:warehouseId/reports/stock.csv` | Every SKU with bin, available/reserved/damaged, prices and `stock_value` = (available + reserved) × latest batch cost (blank when the SKU has no batch). |
| GET | `/:warehouseId/reports/movements.csv?from&to` | Ledger rows (default 7 days, max 92). |
| GET | `/:warehouseId/reports/orders.csv?from&to` | Orders placed in range (default 30 days, max 366). |

## Development seed (`prisma/seed/ops.ts`)

Runs after `core.ts`: 8 fictional Karnataka suppliers (Hubballi grain & FMCG, Gadag APMC vegetable/fruit agents,
a Dharwad dairy co-operative, Gadag snacks, Dharwad stationery, Lakshmeshwar pooja/pharma), an opening batch for
every stocked warehouse row (remaining = current stock, shelf-life based mfg/expiry; some expire within 7 days and
one is already expired), damaged units at WH-GDG-01 (DAMAGED ledger rows), purchase orders
`PO-WHGDG01-SEED-001` (DRAFT), `-002` (ORDERED), `-003` (PARTIALLY_RECEIVED, with received batches + INWARD rows),
and one WH-GDG-01 → WH-RON-01 transfer in transit. Idempotent.
