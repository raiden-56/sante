import type { FulfilmentSourceType, PaymentType, Prisma, PrismaClient, TicketCategory, TicketStatus } from '@prisma/client';
import { calculatePricing, type PricingLine } from '@santhe/shared';

/**
 * Admin seed (runs after core.ts and ops.ts). Idempotent: every row is keyed so reruns add nothing new.
 *
 *  - ~135 historical orders over the last 30 days (120 DELIVERED, 15 CANCELLED) across both warehouses and the
 *    four approved shops, for Asha, Ravi and five extra seeded customers. Orders are keyed by idempotencyKey
 *    `seed-<n>`; prices come from current inventory through the shared pricing engine.
 *    Each order gets: items, status history, a payment transaction (UPI verified by the rider with a
 *    PaymentVerification row, or COD cash collected), delivery assignment + DeliveryEarning, a Commission row for
 *    shop orders, and RESERVE → COMMIT (or RESERVE → RELEASE) ledger rows. Delivered quantities are deducted from
 *    availableQty, never taking an item below 5 units.
 *  - No in-progress orders are created (the live flows create those).
 *  - 6 support tickets in mixed states with messages, and a few notifications (incl. one broadcast).
 */

const DAY = 86_400_000;
const MIN = 60_000;
const IST = 330 * MIN;

/** Deterministic 0..1 value for a key (FNV-1a), so reruns make identical choices. */
function rand(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100_000) / 100_000;
}
const pick = <T>(items: T[], key: string): T => items[Math.floor(rand(key) * items.length) % items.length]!;
const between = (min: number, max: number, key: string) => min + Math.floor(rand(key) * (max - min + 1));

const EXTRA_CUSTOMERS = [
  { email: 'girish@santhe.local', phone: '+919900000050', fullName: 'Girish Hosmani', town: 'GADAG', line1: '5th Cross, Hudco Colony', pincode: '582103', city: 'Gadag', lat: 15.4268, lng: 75.6402 },
  { email: 'shobha@santhe.local', phone: '+919900000051', fullName: 'Shobha Patil', town: 'GADAG', line1: 'Kalasapur Road, Ward 21', pincode: '582102', city: 'Betageri', lat: 15.4412, lng: 75.6488 },
  { email: 'nagaraj@santhe.local', phone: '+919900000052', fullName: 'Nagaraj Kori', town: 'NARGUND', line1: 'Dandapur Oni, near Water Tank', pincode: '582207', city: 'Nargund', lat: 15.7198, lng: 75.3876 },
  { email: 'rekha@santhe.local', phone: '+919900000053', fullName: 'Rekha Hiremath', town: 'RON', line1: 'Gajendragad Road, 2nd Lane', pincode: '582209', city: 'Ron', lat: 15.6975, lng: 75.7338 },
  { email: 'mallikarjun@santhe.local', phone: '+919900000054', fullName: 'Mallikarjun Sajjan', town: 'LAKSHMESHWAR', line1: 'Hosa Oni, behind Someshwara Temple', pincode: '582116', city: 'Lakshmeshwar', lat: 15.1281, lng: 75.4662 },
] as const;

/** Fulfilment sources by code with their town and order share (weights sum to 100). */
const SOURCES: Array<{ type: FulfilmentSourceType; code: string; town: string; weight: number }> = [
  { type: 'WAREHOUSE', code: 'WH-GDG-01', town: 'GADAG', weight: 34 },
  { type: 'SHOP', code: 'SHP-GDG-001', town: 'GADAG', weight: 15 },
  { type: 'SHOP', code: 'SHP-GDG-002', town: 'GADAG', weight: 12 },
  { type: 'SHOP', code: 'SHP-NRG-001', town: 'NARGUND', weight: 15 },
  { type: 'WAREHOUSE', code: 'WH-RON-01', town: 'RON', weight: 13 },
  { type: 'SHOP', code: 'SHP-LKM-001', town: 'LAKSHMESHWAR', weight: 11 },
];

const DELIVERED_COUNT = 120;
const CANCELLED_COUNT = 15;

interface Customer {
  id: string;
  fullName: string;
  phone: string;
  town: string;
  address: { id: string; label: string; line1: string; line2: string | null; landmark: string | null; pincode: string; city: string; lat: number; lng: number };
}

interface Source {
  type: FulfilmentSourceType;
  id: string;
  code: string;
  name: string;
  town: string;
  weight: number;
  lat: number;
  lng: number;
  zoneId: string;
  zone: { baseDeliveryFeePaise: number; perKmFeePaise: number; freeDeliveryAbovePaise: number; minOrderPaise: number; handlingFeePaise: number; baseEtaMinutes: number };
  commissionBps: number | null;
  ownerId: string | null;
  staffIds: string[];
  qrId: string | null;
}

function must<T>(v: T | null | undefined, what: string): T {
  if (v == null) throw new Error(`[seed:admin] ${what} not found – run core.ts first (see CONTRIBUTING.md demo data).`);
  return v;
}

/** IST wall-clock time `daysAgo` days back at hh:mm, as a UTC Date. */
function istAt(now: Date, daysAgo: number, hh: number, mm: number): Date {
  const ist = new Date(now.getTime() + IST);
  const day = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - daysAgo * DAY;
  return new Date(day + (hh * 60 + mm) * MIN - IST);
}

export async function seedAdmin(prisma: PrismaClient) {
  const now = new Date();
  const byEmail = async (email: string) => must(await prisma.user.findUnique({ where: { email } }), `User ${email}`);

  const [admin, supportAgent, asha, ravi, manju, imran] = await Promise.all(
    ['admin@santhe.local', 'support@santhe.local', 'asha@santhe.local', 'ravi@santhe.local', 'manju@santhe.local', 'imran@santhe.local'].map(byEmail),
  );
  const riders = [manju!, imran!];
  for (const r of riders) must(await prisma.deliveryPartner.findUnique({ where: { userId: r.id } }), `Delivery partner ${r.email}`);
  const customerRole = must(await prisma.role.findUnique({ where: { code: 'CUSTOMER' } }), 'Role CUSTOMER');

  // ── Customers ──
  const customers: Customer[] = [];
  const addCustomer = async (u: { id: string; fullName: string; phone: string | null }, town: string, fallback?: (typeof EXTRA_CUSTOMERS)[number]) => {
    let addr = await prisma.customerAddress.findFirst({ where: { userId: u.id, deletedAt: null }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] });
    if (!addr && fallback) {
      addr = await prisma.customerAddress.create({
        data: { userId: u.id, label: 'Home', contactName: u.fullName, contactPhone: fallback.phone, line1: fallback.line1, pincode: fallback.pincode, city: fallback.city, lat: fallback.lat, lng: fallback.lng, isDefault: true },
      });
    }
    const a = must(addr, `Address for ${u.fullName}`);
    customers.push({
      id: u.id,
      fullName: u.fullName,
      phone: u.phone ?? a.contactPhone,
      town,
      address: { id: a.id, label: a.label, line1: a.line1, line2: a.line2, landmark: a.landmark, pincode: a.pincode, city: a.city, lat: a.lat, lng: a.lng },
    });
  };
  await addCustomer(asha!, 'GADAG');
  await addCustomer(ravi!, 'NARGUND');
  for (const c of EXTRA_CUSTOMERS) {
    const u = await prisma.user.upsert({
      where: { email: c.email },
      update: {},
      create: { email: c.email, phone: c.phone, fullName: c.fullName, status: 'ACTIVE', phoneVerified: true, roles: { create: { roleId: customerRole.id, grantedBy: 'seed' } } },
    });
    await prisma.customerProfile.upsert({ where: { userId: u.id }, update: {}, create: { userId: u.id } });
    await addCustomer(u, c.town, c);
  }

  // ── Sources ──
  const sources: Source[] = [];
  for (const s of SOURCES) {
    if (s.type === 'WAREHOUSE') {
      const w = must(await prisma.warehouse.findUnique({ where: { code: s.code }, include: { zone: true, staff: { where: { isActive: true } } } }), `Warehouse ${s.code}`);
      const zone = must(w.zone, `Zone of ${s.code}`);
      const qr = await prisma.paymentMethod.findFirst({ where: { warehouseId: w.id, ownershipStatus: 'APPROVED', isActive: true, deletedAt: null } });
      sources.push({ ...s, id: w.id, name: w.name, lat: w.lat, lng: w.lng, zoneId: zone.id, zone, commissionBps: null, ownerId: null, staffIds: w.staff.map((x) => x.userId), qrId: qr?.id ?? null });
    } else {
      const sh = await prisma.shop.findUnique({ where: { code: s.code }, include: { zone: true } });
      if (!sh || sh.status !== 'APPROVED' || !sh.zone) {
        console.warn(`  [seed:admin] shop ${s.code} missing or not approved – skipped`);
        continue;
      }
      const qr = await prisma.paymentMethod.findFirst({ where: { shopId: sh.id, ownershipStatus: 'APPROVED', isActive: true, deletedAt: null } });
      sources.push({ ...s, id: sh.id, name: sh.name, lat: sh.lat, lng: sh.lng, zoneId: sh.zone.id, zone: sh.zone, commissionBps: sh.commissionBps, ownerId: sh.ownerId, staffIds: [], qrId: qr?.id ?? null });
    }
  }
  if (!sources.length) throw new Error('[seed:admin] no fulfilment sources found – run core.ts first');
  const totalWeight = sources.reduce((a, s) => a + s.weight, 0);
  const sourceFor = (key: string) => {
    let r = rand(key) * totalWeight;
    for (const s of sources) {
      r -= s.weight;
      if (r < 0) return s;
    }
    return sources[0]!;
  };

  const earnings = await prisma.appSetting.findUnique({ where: { key: 'delivery.earnings' } });
  const earningCfg = { basePaise: 3000, perKmPaise: 600, includedKm: 2, ...((earnings?.value as object | null) ?? {}) } as { basePaise: number; perKmPaise: number; includedKm: number };

  // ── Orders ──
  let created = 0;
  const cashInHand = new Map<string, number>();
  const total = DELIVERED_COUNT + CANCELLED_COUNT;
  for (let n = 1; n <= total; n++) {
    const key = `seed-${n}`;
    if (await prisma.order.findFirst({ where: { idempotencyKey: key }, select: { id: true } })) continue;
    const delivered = n <= DELIVERED_COUNT;
    const source = sourceFor(`${key}:src`);
    const local = customers.filter((c) => c.town === source.town);
    const customer = pick(local.length ? local : customers, `${key}:cust`);

    // Items from current inventory, only rows that keep ≥ 5 units after this order.
    const invInclude = { variant: { include: { product: { include: { category: true } } } } } as const;
    const inventory: Array<Prisma.ShopInventoryGetPayload<{ include: typeof invInclude }> | Prisma.WarehouseInventoryGetPayload<{ include: typeof invInclude }>> =
      source.type === 'WAREHOUSE'
        ? await prisma.warehouseInventory.findMany({
            where: { warehouseId: source.id, isListed: true, availableQty: { gte: 9 }, variant: { isActive: true, deletedAt: null } },
            include: invInclude,
            orderBy: { variantId: 'asc' },
          })
        : await prisma.shopInventory.findMany({
            where: { shopId: source.id, isListed: true, availableQty: { gte: 9 }, variant: { isActive: true, deletedAt: null } },
            include: invInclude,
            orderBy: { variantId: 'asc' },
          });
    if (inventory.length < 2) continue;
    const lineCount = between(1, Math.min(5, inventory.length), `${key}:lines`);
    const chosen = new Map<string, (typeof inventory)[number]>();
    for (let i = 0; chosen.size < lineCount && i < lineCount * 4; i++) {
      const row = pick(inventory, `${key}:item:${i}`);
      chosen.set(row.variantId, row);
    }
    const lines = [...chosen.values()].map((row, i) => ({
      row,
      quantity: Math.max(1, Math.min(between(1, 3, `${key}:qty:${i}`), row.availableQty - 5)),
    }));
    const pricingLines: Array<PricingLine & { categoryCommissionBps: number }> = lines.map(({ row, quantity }) => ({
      variantId: row.variantId,
      quantity,
      unitMrpPaise: row.variant.mrpPaise,
      unitPricePaise: row.pricePaise,
      discountBps: row.discountBps,
      taxBps: row.variant.product.category.taxBps,
      categoryCommissionBps: row.variant.product.category.commissionBps,
    }));
    const commissionBps =
      source.type === 'WAREHOUSE'
        ? 0
        : source.commissionBps ??
          Math.round(pricingLines.reduce((a, l) => a + l.unitPricePaise * l.quantity * l.categoryCommissionBps, 0) / Math.max(1, pricingLines.reduce((a, l) => a + l.unitPricePaise * l.quantity, 0)));
    const distanceKm = Math.round((0.6 + rand(`${key}:dist`) * 3.8) * 10) / 10;
    const pricing = calculatePricing({ lines: pricingLines, zone: source.zone, distanceKm, commissionBps });

    // Timeline (IST daytime, 1–30 days ago so nothing is still "in progress").
    const daysAgo = between(1, 30, `${key}:day`);
    const placedAt = istAt(now, daysAgo, between(7, 20, `${key}:hh`), between(0, 59, `${key}:mm`));
    const t = (base: Date, minMin: number, maxMin: number, k: string) => new Date(base.getTime() + between(minMin, maxMin, `${key}:${k}`) * MIN);
    const acceptedAt = t(placedAt, 1, 5, 'acc');
    const preparingAt = t(acceptedAt, 0, 2, 'prep');
    const packedAt = t(preparingAt, 4, 14, 'pack');
    const assignedAt = t(packedAt, 1, 4, 'asg');
    const pickedUpAt = t(assignedAt, 3, 9, 'pick');
    const outAt = t(pickedUpAt, 0, 1, 'out');
    const deliveredAt = t(outAt, 7, 24, 'drop');
    const rider = pick(riders, `${key}:rider`);
    const storeActor = source.type === 'SHOP' ? { id: source.ownerId, role: 'RETAILER' } : { id: source.staffIds[0] ?? admin!.id, role: 'WAREHOUSE_MANAGER' };

    const paymentType: PaymentType = source.qrId && rand(`${key}:pay`) < 0.55 ? 'UPI_QR' : 'COD';

    // Cancellation shape (cancelled orders only).
    const cancelIdx = n - DELIVERED_COUNT; // 1..15
    const cancelStage: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'PICKED_UP' = delivered
      ? 'PLACED'
      : cancelIdx <= 6
        ? 'PLACED'
        : cancelIdx <= 10
          ? 'ACCEPTED'
          : cancelIdx <= 13
            ? 'PREPARING'
            : 'PICKED_UP';
    // Two cancelled UPI orders were paid before cancelling, so refunds exist (one processed, one open).
    const paidThenCancelled = !delivered && (cancelIdx === 8 || cancelIdx === 12) && !!source.qrId;
    const effectivePaymentType: PaymentType = paidThenCancelled ? 'UPI_QR' : paymentType;
    const cancelledAt = !delivered
      ? cancelStage === 'PLACED'
        ? t(placedAt, 2, 9, 'cxl')
        : cancelStage === 'ACCEPTED'
          ? t(acceptedAt, 1, 6, 'cxl')
          : cancelStage === 'PREPARING'
            ? t(preparingAt, 2, 8, 'cxl')
            : t(pickedUpAt, 10, 30, 'cxl')
      : null;
    const cancelReasons = {
      PLACED: ['Ordered by mistake', 'Wanted to change the delivery address', 'Found it cheaper nearby'],
      ACCEPTED: ['Delivery time too long', 'Item quantity was wrong'],
      PREPARING: ['Key item out of stock at the store', 'Customer asked to cancel – going out of town'],
      PICKED_UP: ['Customer not reachable at the address', 'Rider vehicle breakdown – order could not be delivered'],
    } as const;
    const cancelReason = !delivered ? pick([...cancelReasons[cancelStage]], `${key}:reason`) : null;
    const cancelledBy = !delivered ? (cancelStage === 'PLACED' || cancelStage === 'ACCEPTED' ? customer.id : cancelStage === 'PREPARING' ? storeActor.id ?? admin!.id : admin!.id) : null;
    const cancelledByRole = !delivered ? (cancelStage === 'PLACED' || cancelStage === 'ACCEPTED' ? 'CUSTOMER' : cancelStage === 'PREPARING' ? storeActor.role : 'SUPER_ADMIN') : null;

    const d = new Date(placedAt.getTime() + IST);
    const orderNumber = `SN${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}SEED${String(n).padStart(3, '0')}`;

    const history: Array<{ from: Prisma.OrderStatusHistoryCreateManyInput['fromStatus']; to: Prisma.OrderStatusHistoryCreateManyInput['toStatus']; at: Date; actorId: string | null; role: string; note?: string }> = [
      { from: null, to: 'PLACED', at: placedAt, actorId: customer.id, role: 'CUSTOMER' },
    ];
    const reached = (stage: number) => delivered || ['PLACED', 'ACCEPTED', 'PREPARING', 'PICKED_UP'].indexOf(cancelStage) >= stage;
    if (reached(1)) history.push({ from: 'PLACED', to: 'ACCEPTED', at: acceptedAt, actorId: storeActor.id, role: storeActor.role });
    if (reached(2)) history.push({ from: 'ACCEPTED', to: 'PREPARING', at: preparingAt, actorId: storeActor.id, role: storeActor.role });
    const pastPacking = delivered || cancelStage === 'PICKED_UP';
    if (pastPacking) {
      history.push({ from: 'PREPARING', to: 'PACKED', at: packedAt, actorId: storeActor.id, role: storeActor.role });
      history.push({ from: 'PACKED', to: 'RIDER_ASSIGNED', at: assignedAt, actorId: rider.id, role: 'DELIVERY_PARTNER' });
      history.push({ from: 'RIDER_ASSIGNED', to: 'PICKED_UP', at: pickedUpAt, actorId: rider.id, role: 'DELIVERY_PARTNER' });
      history.push({ from: 'PICKED_UP', to: 'OUT_FOR_DELIVERY', at: outAt, actorId: rider.id, role: 'DELIVERY_PARTNER' });
    }
    if (delivered) history.push({ from: 'OUT_FOR_DELIVERY', to: 'DELIVERED', at: deliveredAt, actorId: rider.id, role: 'DELIVERY_PARTNER' });
    else history.push({ from: history[history.length - 1]!.to, to: 'CANCELLED', at: cancelledAt!, actorId: cancelledBy, role: cancelledByRole!, note: cancelReason ?? undefined });

    const paid = delivered || paidThenCancelled;
    const paymentStatus = paid ? (paidThenCancelled && cancelIdx === 8 ? 'REFUNDED' : 'VERIFIED') : 'FAILED';
    const paidAt = delivered ? (effectivePaymentType === 'UPI_QR' ? t(outAt, 2, 6, 'paid') : t(deliveredAt, -1, 0, 'paid')) : t(placedAt, 1, 3, 'paid');
    const sourceWhere = source.type === 'SHOP' ? { shopId: source.id } : { warehouseId: source.id };

    await prisma.$transaction(async (tx) => {
      const order = await tx.order.create({
        data: {
          orderNumber,
          customerId: customer.id,
          idempotencyKey: key,
          sourceType: source.type,
          shopId: source.type === 'SHOP' ? source.id : null,
          warehouseId: source.type === 'WAREHOUSE' ? source.id : null,
          zoneId: source.zoneId,
          status: delivered ? 'DELIVERED' : 'CANCELLED',
          addressSnapshot: { ...customer.address, contactName: customer.fullName, contactPhone: customer.phone, isDefault: true },
          deliveryInstructions: rand(`${key}:note`) < 0.25 ? pick(['Ring the bell twice', 'Leave with the security guard', 'Call before reaching – no name board', 'Please do not ring, baby sleeping'], `${key}:notetext`) : null,
          contactPhone: customer.phone,
          itemsTotalPaise: pricing.itemsTotalPaise,
          discountPaise: pricing.productSavingsPaise,
          couponDiscountPaise: 0,
          deliveryFeePaise: pricing.deliveryFeePaise,
          handlingFeePaise: pricing.handlingFeePaise,
          taxPaise: pricing.taxPaise,
          totalPaise: pricing.totalPaise,
          commissionPaise: pricing.commissionPaise,
          distanceKm,
          etaMinutes: source.zone.baseEtaMinutes + Math.ceil(distanceKm * 4),
          prepMinutes: between(6, 15, `${key}:prepmin`),
          paymentType: effectivePaymentType,
          paymentStatus,
          stockReserved: false,
          stockCommitted: delivered,
          cancelReason,
          cancelledById: cancelledBy,
          placedAt,
          acceptedAt: reached(1) ? acceptedAt : null,
          packedAt: pastPacking ? packedAt : null,
          pickedUpAt: pastPacking ? pickedUpAt : null,
          deliveredAt: delivered ? deliveredAt : null,
          cancelledAt,
          createdAt: placedAt,
          items: {
            create: pricing.lines.map((l) => {
              const row = chosen.get(l.variantId)!;
              return {
                variantId: l.variantId,
                productName: row.variant.product.name,
                variantLabel: row.variant.label,
                quantity: l.quantity,
                unitMrpPaise: l.unitMrpPaise,
                unitPricePaise: l.finalUnitPricePaise,
                lineTotalPaise: l.lineTotalPaise,
                taxBps: l.taxBps,
                createdAt: placedAt,
              };
            }),
          },
          statusHistory: {
            create: history.map((h) => ({ fromStatus: h.from, toStatus: h.to, actorId: h.actorId, actorRole: h.role, note: h.note ?? null, createdAt: h.at })),
          },
        },
      });

      // Payment + verification ledger.
      const payment = await tx.paymentTransaction.create({
        data: {
          orderId: order.id,
          paymentMethodId: effectivePaymentType === 'UPI_QR' ? source.qrId : null,
          type: effectivePaymentType,
          status: paymentStatus,
          amountPaise: pricing.totalPaise,
          receivedPaise: paid ? pricing.totalPaise : 0,
          customerReference: effectivePaymentType === 'UPI_QR' && rand(`${key}:utr`) < 0.6 ? String(400000000000 + Math.floor(rand(`${key}:utrn`) * 99999999999)).slice(0, 12) : null,
          createdAt: placedAt,
        },
      });
      if (paid) {
        const verifier = delivered ? { id: rider.id, role: 'DELIVERY_PARTNER' } : { id: storeActor.id ?? admin!.id, role: storeActor.role };
        await tx.paymentVerification.create({
          data: {
            transactionId: payment.id,
            orderId: order.id,
            action: 'CONFIRM',
            actorId: verifier.id,
            actorRole: verifier.role,
            amountPaise: pricing.totalPaise,
            transactionRef: effectivePaymentType === 'UPI_QR' ? `T${String(Math.floor(rand(`${key}:ref`) * 1e10)).padStart(10, '0')}` : null,
            idempotencyKey: `seed-pv-${n}`,
            createdAt: paidAt,
          },
        });
        if (effectivePaymentType === 'COD' && delivered && daysAgo <= 2) cashInHand.set(rider.id, (cashInHand.get(rider.id) ?? 0) + pricing.totalPaise);
      }

      // Refunds for the two paid-then-cancelled orders.
      if (paidThenCancelled) {
        const processed = cancelIdx === 8;
        await tx.refund.create({
          data: {
            orderId: order.id,
            amountPaise: pricing.totalPaise,
            reason: `Order cancelled: ${cancelReason}`,
            status: processed ? 'PROCESSED' : 'REQUESTED',
            method: processed ? 'UPI' : null,
            reference: processed ? `RF${n}${String(Math.floor(rand(`${key}:rf`) * 1e8)).padStart(8, '0')}` : null,
            requestedById: cancelledBy ?? admin!.id,
            processedById: processed ? admin!.id : null,
            processedAt: processed ? new Date(cancelledAt!.getTime() + DAY) : null,
            createdAt: cancelledAt!,
          },
        });
      }

      // Delivery assignment(s) and earnings.
      if (pastPacking) {
        const other = riders.find((r) => r.id !== rider.id);
        if (other && rand(`${key}:decline`) < 0.12) {
          await tx.deliveryAssignment.create({
            data: { orderId: order.id, partnerId: other.id, status: 'REJECTED', offeredAt: packedAt, respondedAt: new Date(packedAt.getTime() + 40_000), rejectReason: 'Too far from my location', createdAt: packedAt },
          });
        }
        await tx.deliveryAssignment.create({
          data: {
            orderId: order.id,
            partnerId: rider.id,
            status: delivered ? 'DELIVERED' : 'CANCELLED',
            offeredAt: new Date(assignedAt.getTime() - 30_000),
            respondedAt: assignedAt,
            pickedUpAt,
            deliveredAt: delivered ? deliveredAt : null,
            createdAt: assignedAt,
          },
        });
        if (delivered) {
          const extraKm = Math.max(0, Math.ceil(distanceKm - earningCfg.includedKm));
          await tx.deliveryEarning.create({
            data: {
              partnerId: rider.id,
              orderId: order.id,
              basePaise: earningCfg.basePaise,
              distancePaise: extraKm * earningCfg.perKmPaise,
              totalPaise: earningCfg.basePaise + extraKm * earningCfg.perKmPaise,
              isPaidOut: daysAgo > 7,
              createdAt: deliveredAt,
            },
          });
        }
      }

      if (delivered && source.type === 'SHOP') {
        await tx.commission.create({
          data: { orderId: order.id, shopId: source.id, rateBps: commissionBps, basePaise: pricing.itemsTotalPaise, amountPaise: pricing.commissionPaise, createdAt: deliveredAt },
        });
      }

      // Stock ledger: RESERVE at placement, then COMMIT on delivery or RELEASE on cancellation.
      for (const l of pricing.lines) {
        const q = l.quantity;
        if (delivered) {
          const upd =
            source.type === 'SHOP'
              ? await tx.shopInventory.updateMany({ where: { shopId: source.id, variantId: l.variantId, availableQty: { gte: q + 5 } }, data: { availableQty: { decrement: q }, version: { increment: 1 } } })
              : await tx.warehouseInventory.updateMany({ where: { warehouseId: source.id, variantId: l.variantId, availableQty: { gte: q + 5 } }, data: { availableQty: { decrement: q }, version: { increment: 1 } } });
          if (upd.count === 0) throw new Error(`[seed:admin] stock for ${l.variantId} at ${source.code} would drop below 5`);
        }
        const row =
          source.type === 'SHOP'
            ? await tx.shopInventory.findUniqueOrThrow({ where: { shopId_variantId: { shopId: source.id, variantId: l.variantId } } })
            : await tx.warehouseInventory.findUniqueOrThrow({ where: { warehouseId_variantId: { warehouseId: source.id, variantId: l.variantId } } });
        const base = { sourceType: source.type, ...sourceWhere, variantId: l.variantId, orderId: order.id };
        await tx.inventoryTransaction.create({
          data: { ...base, type: 'RESERVE', quantity: -q, balanceAfter: delivered ? row.availableQty : row.availableQty - q, actorId: customer.id, createdAt: placedAt },
        });
        await tx.inventoryTransaction.create({
          data: delivered
            ? { ...base, type: 'COMMIT', quantity: 0, balanceAfter: row.availableQty, actorId: rider.id, createdAt: deliveredAt }
            : { ...base, type: 'RELEASE', quantity: q, balanceAfter: row.availableQty, actorId: cancelledBy, reason: 'Order cancelled', createdAt: cancelledAt! },
        });
      }
    }, { timeout: 30_000 });
    created++;
  }
  for (const [riderId, paise] of cashInHand) {
    await prisma.deliveryPartner.update({ where: { userId: riderId }, data: { cashInHandPaise: { increment: paise } } });
  }
  // Ratings from delivered history (stable values for the analytics screens).
  await prisma.deliveryPartner.update({ where: { userId: manju!.id }, data: { rating: 4.7 } });
  await prisma.deliveryPartner.update({ where: { userId: imran!.id }, data: { rating: 4.5 } });
  console.log(`  historical orders ${created} new (${total} target)`);

  // ── Support tickets ──
  const ticketsByCustomer = async (customerId: string, status: 'DELIVERED' | 'CANCELLED', skip = 0) =>
    prisma.order.findFirst({ where: { customerId, status, idempotencyKey: { startsWith: 'seed-' } }, orderBy: { placedAt: 'desc' }, skip, select: { id: true, customerId: true } });
  const girish = customers.find((c) => c.fullName === 'Girish Hosmani');
  const shobha = customers.find((c) => c.fullName === 'Shobha Patil');
  const riderOrder = await prisma.order.findFirst({ where: { status: 'DELIVERED', idempotencyKey: { startsWith: 'seed-' }, assignments: { some: { partnerId: manju!.id, status: 'DELIVERED' } } }, orderBy: { placedAt: 'desc' }, select: { id: true } });

  const tickets: Array<{
    number: string;
    userId: string;
    orderId: string | null;
    category: TicketCategory;
    status: TicketStatus;
    subject: string;
    description: string;
    assignedToId: string | null;
    daysAgo: number;
    messages: Array<{ authorId: string; role: string; body: string; internal?: boolean; afterMin: number }>;
  }> = [];
  const ashaOrder = await ticketsByCustomer(asha!.id, 'DELIVERED');
  if (ashaOrder)
    tickets.push({
      number: 'TKSEED001',
      userId: asha!.id,
      orderId: ashaOrder.id,
      category: 'MISSING_PRODUCT',
      status: 'OPEN',
      subject: 'One item missing from my order',
      description: 'I ordered two packets but only one came in the bag. Please check and send the missing packet or refund it.',
      assignedToId: null,
      daysAgo: 1,
      messages: [],
    });
  const raviOrder = await ticketsByCustomer(ravi!.id, 'DELIVERED');
  if (raviOrder)
    tickets.push({
      number: 'TKSEED002',
      userId: ravi!.id,
      orderId: raviOrder.id,
      category: 'DELIVERY_DELAY',
      status: 'IN_PROGRESS',
      subject: 'ಆರ್ಡರ್ ತುಂಬಾ ತಡವಾಗಿ ಬಂತು',
      description: 'ಆರ್ಡರ್ 45 ನಿಮಿಷ ತಡವಾಗಿ ಬಂತು. ಹಾಲು ಸ್ವಲ್ಪ ಬಿಸಿಯಾಗಿತ್ತು. ದಯವಿಟ್ಟು ಪರಿಶೀಲಿಸಿ.',
      assignedToId: supportAgent!.id,
      daysAgo: 3,
      messages: [
        { authorId: supportAgent!.id, role: 'SUPPORT_AGENT', body: 'ನಮಸ್ಕಾರ ರವಿ ಅವರೇ, ತಡವಾದುದಕ್ಕೆ ಕ್ಷಮಿಸಿ. ಅಂಗಡಿ ಮತ್ತು ಡೆಲಿವರಿ ಪಾಲುದಾರರೊಂದಿಗೆ ಮಾತನಾಡಿ ತಿಳಿಸುತ್ತೇವೆ.', afterMin: 25 },
        { authorId: supportAgent!.id, role: 'SUPPORT_AGENT', body: 'Store packed late – only one staff member on shift that evening. Checking whether a delivery-fee refund is appropriate.', internal: true, afterMin: 40 },
      ],
    });
  const girishOrder = girish ? await ticketsByCustomer(girish.id, 'DELIVERED') : null;
  if (girish && girishOrder)
    tickets.push({
      number: 'TKSEED003',
      userId: girish.id,
      orderId: girishOrder.id,
      category: 'DAMAGED_PRODUCT',
      status: 'AWAITING_CUSTOMER',
      subject: 'Oil pouch leaking on delivery',
      description: 'The sunflower oil pouch was leaking and stained the other items in the bag.',
      assignedToId: supportAgent!.id,
      daysAgo: 4,
      messages: [{ authorId: supportAgent!.id, role: 'SUPPORT_AGENT', body: 'Sorry about this, Girish. Could you share a photo of the pouch so we can arrange a replacement or refund?', afterMin: 30 }],
    });
  const ashaOrder2 = await ticketsByCustomer(asha!.id, 'DELIVERED', 1);
  if (ashaOrder2)
    tickets.push({
      number: 'TKSEED004',
      userId: asha!.id,
      orderId: ashaOrder2.id,
      category: 'PAYMENT_ISSUE',
      status: 'RESOLVED',
      subject: 'Paid by UPI but app showed unpaid for a while',
      description: 'I paid using PhonePe but the order showed payment pending until the rider arrived.',
      assignedToId: supportAgent!.id,
      daysAgo: 9,
      messages: [
        { authorId: supportAgent!.id, role: 'SUPPORT_AGENT', body: 'UPI payments are confirmed by the delivery partner after checking the store’s merchant app, so the status changes at handover. Your payment is verified – nothing more to do.', afterMin: 20 },
        { authorId: asha!.id, role: 'CUSTOMER', body: 'Okay, understood. Thank you!', afterMin: 60 },
      ],
    });
  const shobhaOrder = shobha ? await ticketsByCustomer(shobha.id, 'CANCELLED') : null;
  const refundOrder = await prisma.refund.findFirst({ where: { order: { idempotencyKey: { startsWith: 'seed-' } } }, select: { orderId: true, order: { select: { customerId: true } } } });
  const closedTarget = shobha && shobhaOrder ? { userId: shobha.id, orderId: shobhaOrder.id } : refundOrder ? { userId: refundOrder.order.customerId, orderId: refundOrder.orderId } : null;
  if (closedTarget)
    tickets.push({
      number: 'TKSEED005',
      userId: closedTarget.userId,
      orderId: closedTarget.orderId,
      category: 'REFUND_ISSUE',
      status: 'CLOSED',
      subject: 'When will I get my money back?',
      description: 'My order was cancelled. I want to know when the refund will reach my account.',
      assignedToId: supportAgent!.id,
      daysAgo: 14,
      messages: [{ authorId: supportAgent!.id, role: 'SUPPORT_AGENT', body: 'Refunds to UPI are processed within 1–2 working days of cancellation. We have confirmed it is done. Closing this ticket.', afterMin: 45 }],
    });
  if (riderOrder)
    tickets.push({
      number: 'TKSEED006',
      userId: manju!.id,
      orderId: riderOrder.id,
      category: 'OTHER',
      status: 'OPEN',
      subject: 'Customer gate locked, waited 10 minutes',
      description: 'ಗ್ರಾಹಕರ ಮನೆ ಗೇಟ್ ಬೀಗ ಹಾಕಲಾಗಿತ್ತು, ಕರೆ ಸ್ವೀಕರಿಸಲಿಲ್ಲ. 10 ನಿಮಿಷ ಕಾದು ನಂತರ ತಲುಪಿಸಿದೆ. ದಯವಿಟ್ಟು ಕಾಯುವ ಸಮಯ ಪರಿಗಣಿಸಿ.',
      assignedToId: null,
      daysAgo: 2,
      messages: [],
    });

  let ticketsCreated = 0;
  for (const tk of tickets) {
    if (await prisma.supportTicket.findUnique({ where: { ticketNumber: tk.number }, select: { id: true } })) continue;
    const createdAt = new Date(now.getTime() - tk.daysAgo * DAY);
    const ticket = await prisma.supportTicket.create({
      data: {
        ticketNumber: tk.number,
        userId: tk.userId,
        orderId: tk.orderId,
        category: tk.category,
        subject: tk.subject,
        description: tk.description,
        attachments: [],
        status: tk.status,
        assignedToId: tk.assignedToId,
        resolvedAt: tk.status === 'RESOLVED' || tk.status === 'CLOSED' ? new Date(createdAt.getTime() + 2 * 3600_000) : null,
        createdAt,
      },
    });
    for (const m of tk.messages) {
      await prisma.ticketMessage.create({
        data: { ticketId: ticket.id, authorId: m.authorId, authorRole: m.role, body: m.body, attachments: [], isInternal: !!m.internal, createdAt: new Date(createdAt.getTime() + m.afterMin * MIN) },
      });
    }
    ticketsCreated++;
  }
  console.log(`  support tickets ${ticketsCreated} new (${tickets.length} total)`);

  // ── Notifications ──
  const notifications: Array<{ key: string; userIds: string[]; type: string; title: string; body: string; data?: Record<string, unknown>; read?: boolean; daysAgo: number }> = [];
  const pendingShop = await prisma.shop.findFirst({ where: { status: 'PENDING', deletedAt: null }, select: { id: true, name: true } });
  if (pendingShop) notifications.push({ key: 'seed-n-1', userIds: [admin!.id], type: 'RETAILER_APPROVAL', title: 'New shop awaiting approval', body: `${pendingShop.name} submitted documents for review.`, data: { shopId: pendingShop.id, url: '/admin/approvals' }, daysAgo: 2 });
  const pendingRider = await prisma.deliveryPartner.findFirst({ where: { status: 'PENDING' }, include: { user: { select: { fullName: true } } } });
  if (pendingRider) notifications.push({ key: 'seed-n-2', userIds: [admin!.id], type: 'RETAILER_APPROVAL', title: 'New delivery partner application', body: `${pendingRider.user.fullName} applied (${pendingRider.vehicleNumber}).`, data: { url: '/admin/riders' }, daysAgo: 1 });
  if (ashaOrder) notifications.push({ key: 'seed-n-3', userIds: [asha!.id], type: 'ORDER_DELIVERED', title: 'Delivered', body: 'Your recent order has been delivered. Enjoy!', data: { orderId: ashaOrder.id, url: `/orders/${ashaOrder.id}` }, read: true, daysAgo: 1 });
  notifications.push({ key: 'seed-n-4', userIds: [ravi!.id], type: 'TICKET_UPDATE', title: 'Update on ticket TKSEED002', body: 'ನಮಸ್ಕಾರ ರವಿ ಅವರೇ, ತಡವಾದುದಕ್ಕೆ ಕ್ಷಮಿಸಿ…', data: { url: '/support' }, daysAgo: 3 });
  const customerIds = (await prisma.user.findMany({ where: { status: 'ACTIVE', deletedAt: null, roles: { some: { role: { code: 'CUSTOMER' } } }, NOT: { email: 'system@santhe.internal' } }, select: { id: true } })).map((u) => u.id);
  notifications.push({
    key: 'seed-n-5',
    userIds: customerIds,
    type: 'BROADCAST',
    title: 'Ganesha Chaturthi specials are live',
    body: 'Modak ingredients, durva, flowers and clay idols from local Gadag sellers – delivered today.',
    data: { broadcastId: '00000000-0000-4000-8000-5eed00000001', roles: ['CUSTOMER'], sentById: admin!.id },
    daysAgo: 6,
  });
  let notifCreated = 0;
  for (const nf of notifications) {
    const exists = await prisma.notification.findFirst({ where: { data: { path: ['seedKey'], equals: nf.key } }, select: { id: true } });
    if (exists) continue;
    const at = new Date(now.getTime() - nf.daysAgo * DAY);
    await prisma.notification.createMany({
      data: nf.userIds.map((userId) => ({
        userId,
        type: nf.type,
        title: nf.title,
        body: nf.body,
        data: { ...(nf.data ?? {}), seedKey: nf.key } as Prisma.InputJsonValue,
        readAt: nf.read ? at : null,
        createdAt: at,
      })),
    });
    if (nf.type === 'BROADCAST') {
      await prisma.auditLog.create({
        data: { actorId: admin!.id, actorRole: 'SUPER_ADMIN', action: 'NOTIFICATION_BROADCAST', entityType: 'Broadcast', entityId: String(nf.data?.broadcastId), after: { roles: ['CUSTOMER'], title: nf.title, recipients: nf.userIds.length, seed: true }, createdAt: at },
      });
    }
    notifCreated++;
  }
  console.log(`  notifications ${notifCreated} new (${notifications.length} groups)`);
}
