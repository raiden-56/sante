import type { Prisma, PrismaClient } from '@prisma/client';
import { adjustStock } from '../../src/modules/inventory/stock.service.js';

/**
 * Operations seed (retailer/warehouse owner). Runs after core.ts and relies on its natural keys:
 * warehouses WH-GDG-01 / WH-RON-01, users by email, SKUs `SN-<PRODUCT-SLUG>-<n>`.
 *
 * Idempotent: suppliers are matched by name, purchase orders by poNumber, batches by
 * (warehouse, variant, batchNumber); stock movements (damage, PO receipts, transfer) are written only
 * the first time, together with their ledger rows, so availableQty always matches the ledger.
 *
 * Creates
 *  - 8 Karnataka suppliers (fictional firms in Hubballi, Gadag APMC, Dharwad, Lakshmeshwar)
 *  - inventory batches with mfg/expiry dates for every warehouse stock row (remaining = current stock),
 *    including some expiring within 7 days and one already expired but not written off
 *  - a few damaged units at WH-GDG-01 (DAMAGED ledger rows)
 *  - 3 purchase orders for WH-GDG-01: DRAFT, ORDERED, PARTIALLY_RECEIVED (with received batches + INWARD rows)
 *  - one stock transfer WH-GDG-01 → WH-RON-01 in transit (TRANSFER_OUT rows)
 */

const DAY = 86_400_000;

const SUPPLIERS = [
  {
    key: 'grain',
    name: 'Siddharoodha Wholesale Grain Traders',
    contactName: 'Mallikarjun Hubli',
    phone: '+919900000101',
    email: 'orders@siddharoodha-traders.example',
    gstin: '29DEMOS0001A1Z1',
    address: 'Durgadbail Market, Hubballi 580020',
  },
  {
    key: 'apmc',
    name: 'Shree Veerabhadreshwar Vegetable Commission Agents',
    contactName: 'Shivanand Hadimani',
    phone: '+919900000102',
    email: null,
    gstin: null,
    address: 'Shop 27, APMC Yard, Gadag 582101',
  },
  {
    key: 'fruit',
    name: 'Gadag APMC Fruit Merchants – Nadaf & Sons',
    contactName: 'Rafiq Nadaf',
    phone: '+919900000103',
    email: null,
    gstin: null,
    address: 'Fruit Market Section, APMC Yard, Gadag 582101',
  },
  {
    key: 'dairy',
    name: "Dharwad Taluk Dairy Producers' Co-operative",
    contactName: 'Geeta Kulkarni',
    phone: '+919900000104',
    email: 'supply@dharwad-dairy-coop.example',
    gstin: '29DEMOD0002B1Z2',
    address: 'Lakamanahalli Industrial Area, Dharwad 580004',
  },
  {
    key: 'fmcg',
    name: 'Hubballi FMCG Distributors',
    contactName: 'Prashant Jain',
    phone: '+919900000105',
    email: 'dispatch@hubballi-fmcg.example',
    gstin: '29DEMOF0003C1Z3',
    address: 'Gokul Road, Hubballi 580030',
  },
  {
    key: 'snacks',
    name: 'Gadag Bakes & Snacks Supply',
    contactName: 'Vinayak Pattar',
    phone: '+919900000106',
    email: null,
    gstin: '29DEMOG0004D1Z4',
    address: 'Station Road, Gadag 582101',
  },
  {
    key: 'general',
    name: 'Dharwad Stationery & Electricals',
    contactName: 'Anand Joshi',
    phone: '+919900000107',
    email: 'sales@dharwad-stationery.example',
    gstin: '29DEMOE0005E1Z5',
    address: 'Subhash Road, Dharwad 580001',
  },
  {
    key: 'pooja',
    name: 'Lakshmeshwar Pooja Samagri & Pharma Agencies',
    contactName: 'Basavaraj Somapur',
    phone: '+919900000108',
    email: null,
    gstin: '29DEMOL0006F1Z6',
    address: 'Bazar Road, Lakshmeshwar 582116',
  },
] as const;

type SupplierKey = (typeof SUPPLIERS)[number]['key'];

const SUPPLIER_BY_CATEGORY: Record<string, SupplierKey> = {
  'fresh-vegetables': 'apmc',
  'fresh-fruits': 'fruit',
  'dairy-breakfast': 'dairy',
  staples: 'grain',
  'rice-grains': 'grain',
  'atta-flours': 'grain',
  'dals-pulses': 'grain',
  'oils-masalas': 'grain',
  'snacks-namkeen': 'snacks',
  bakery: 'snacks',
  beverages: 'fmcg',
  household: 'fmcg',
  'personal-care': 'fmcg',
  'baby-care': 'fmcg',
  stationery: 'general',
  'electronics-accessories': 'general',
  'pharmacy-otc': 'pooja',
  'festive-pooja': 'pooja',
};

/** Shelf life in days (null = no expiry). Product overrides win over the category default. */
const SHELF_BY_CATEGORY: Record<string, number | null> = {
  'fresh-vegetables': 6,
  'fresh-fruits': 8,
  'dairy-breakfast': 180,
  staples: 240,
  'rice-grains': 270,
  'atta-flours': 120,
  'dals-pulses': 270,
  'oils-masalas': 270,
  'snacks-namkeen': 90,
  bakery: 60,
  beverages: 270,
  household: null,
  'personal-care': 730,
  'baby-care': 730,
  stationery: null,
  'electronics-accessories': null,
  'pharmacy-otc': 730,
  'festive-pooja': null,
};

const SHELF_BY_PRODUCT: Record<string, number> = {
  'toned-milk': 3,
  'fresh-curd': 6,
  'masala-majjige': 4,
  'malai-paneer': 10,
  'table-butter': 120,
  'farm-eggs': 18,
  'fresh-khova': 7,
  'forest-honey': 540,
  'cow-ghee': 270,
  'jolada-rotti': 30,
  'sandwich-bread': 5,
  'brown-bread': 5,
  'plum-cake': 45,
  'khova-peda': 12,
  'shenga-holige': 10,
  'marigold-flowers': 4,
  'pooja-coconut': 30,
  'tender-coconut': 10,
  'drinking-water': 180,
};

/** Long-life items deliberately close to expiry so the "expiring soon" screen has data. */
const FORCE_EXPIRING: Record<string, number> = { 'milk-rusk': 3, 'mango-drink': 5, 'ors-sachets': 6 };
/** Already past expiry and not yet written off. */
const FORCE_EXPIRED: Record<string, number> = { 'banana-chips': -2 };

/** Deterministic pseudo-random in [0, 1) (FNV-1a), stable across seed runs. */
function rand(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10_000) / 10_000;
}

const sku = (slug: string, n = 1) => `SN-${slug.toUpperCase()}-${n}`;

export async function seedOps(prisma: PrismaClient) {
  const now = new Date();

  // ── Prerequisites from core.ts ──
  const [gdg, ron, suresh] = await Promise.all([
    prisma.warehouse.findUnique({ where: { code: 'WH-GDG-01' } }),
    prisma.warehouse.findUnique({ where: { code: 'WH-RON-01' } }),
    prisma.user.findUnique({ where: { email: 'suresh@santhe.local' } }),
  ]);
  if (!gdg || !ron) throw new Error('ops seed: warehouses WH-GDG-01 / WH-RON-01 not found – run the core seed first');
  if (!suresh) throw new Error('ops seed: user suresh@santhe.local not found – run the core seed first');
  const mahesh = await prisma.user.findUnique({ where: { email: 'mahesh@santhe.local' } });

  async function variant(code: string) {
    const v = await prisma.productVariant.findUnique({ where: { sku: code }, select: { id: true, sku: true, basePricePaise: true } });
    if (!v) throw new Error(`ops seed: SKU ${code} not found – the core catalogue seed must run first`);
    return v;
  }

  // ── Suppliers ──
  const supplierIds = new Map<SupplierKey, string>();
  for (const s of SUPPLIERS) {
    const { key, ...data } = s;
    const existing = await prisma.supplier.findFirst({ where: { name: s.name } });
    const row = existing
      ? await prisma.supplier.update({ where: { id: existing.id }, data: { ...data, isActive: true, deletedAt: null } })
      : await prisma.supplier.create({ data });
    supplierIds.set(key, row.id);
  }
  console.log(`  suppliers ${SUPPLIERS.length}`);

  // ── Damaged stock at WH-GDG-01 (before batches, so batch remaining = stock after damage) ──
  const damages = [
    { code: sku('farm-eggs', 1), qty: 2, reason: 'Seed: cracked trays found during receiving' },
    { code: sku('sunflower-oil', 1), qty: 1, reason: 'Seed: pouch leaking' },
    { code: sku('sandwich-bread', 1), qty: 2, reason: 'Seed: packs crushed in transit' },
  ];
  let damaged = 0;
  for (const d of damages) {
    const v = await variant(d.code);
    const already = await prisma.inventoryTransaction.findFirst({ where: { warehouseId: gdg.id, variantId: v.id, type: 'DAMAGED', reason: d.reason } });
    if (already) continue;
    const inv = await prisma.warehouseInventory.findUnique({ where: { warehouseId_variantId: { warehouseId: gdg.id, variantId: v.id } } });
    if (!inv || inv.availableQty < d.qty) continue;
    await prisma.$transaction((tx) =>
      adjustStock(tx, { sourceType: 'WAREHOUSE', warehouseId: gdg.id }, { variantId: v.id, delta: -d.qty, type: 'DAMAGED', reason: d.reason }, suresh.id),
    );
    damaged++;
  }
  console.log(`  damaged stock rows ${damaged}`);

  // ── Opening batches for every stocked warehouse row ──
  let batches = 0;
  for (const wh of [gdg, ron]) {
    const rows = await prisma.warehouseInventory.findMany({
      where: { warehouseId: wh.id, availableQty: { gt: 0 } },
      include: { variant: { select: { sku: true, product: { select: { slug: true, category: { select: { slug: true } } } } } } },
    });
    for (const r of rows) {
      const slug = r.variant.product.slug;
      const cat = r.variant.product.category.slug;
      const key = `${wh.code}:${r.variant.sku}`;
      const shelf = SHELF_BY_PRODUCT[slug] ?? SHELF_BY_CATEGORY[cat] ?? null;
      let mfgDate: Date | null = null;
      let expiryDate: Date | null = null;
      if (shelf !== null) {
        const ageDays = Math.floor(rand(`${key}:age`) * Math.max(1, Math.min(shelf * 0.5, 60)));
        mfgDate = new Date(now.getTime() - ageDays * DAY);
        expiryDate = new Date(mfgDate.getTime() + shelf * DAY);
      }
      const forced = FORCE_EXPIRING[slug] ?? FORCE_EXPIRED[slug];
      if (forced !== undefined && wh.id === gdg.id) {
        expiryDate = new Date(now.getTime() + forced * DAY);
        mfgDate = new Date(expiryDate.getTime() - (shelf ?? 180) * DAY);
      }
      const supplierId = supplierIds.get(SUPPLIER_BY_CATEGORY[cat] ?? 'fmcg') ?? null;
      const costPaise = Math.max(1, Math.round(r.pricePaise * (0.7 + rand(`${key}:cost`) * 0.12)));
      const batchNumber = `OPEN-${wh.code.replace(/[^A-Z0-9]/g, '')}-${r.variant.sku.slice(3)}`.slice(0, 40);
      const existing = await prisma.inventoryBatch.findUnique({
        where: { warehouseId_variantId_batchNumber: { warehouseId: wh.id, variantId: r.variantId, batchNumber } },
        select: { id: true },
      });
      if (existing) continue;
      await prisma.inventoryBatch.create({
        data: {
          warehouseId: wh.id,
          variantId: r.variantId,
          supplierId,
          batchNumber,
          quantity: r.availableQty + r.reservedQty,
          remainingQty: r.availableQty,
          costPaise,
          mfgDate,
          expiryDate,
          receivedAt: mfgDate && mfgDate < now ? new Date(Math.min(now.getTime(), mfgDate.getTime() + DAY)) : now,
        },
      });
      batches++;
    }
  }
  console.log(`  inventory batches ${batches}`);

  // ── Purchase orders for WH-GDG-01 ──
  type Line = { code: string; qty: number; cost: number; received?: number };
  const pos: Array<{ poNumber: string; supplier: SupplierKey; status: 'DRAFT' | 'ORDERED' | 'PARTIALLY_RECEIVED'; expectedInDays: number; lines: Line[] }> = [
    {
      poNumber: 'PO-WHGDG01-SEED-001',
      supplier: 'grain',
      status: 'DRAFT',
      expectedInDays: 4,
      lines: [
        { code: sku('sugar', 1), qty: 40, cost: 4100 },
        { code: sku('jaggery', 1), qty: 25, cost: 5200 },
        { code: sku('iodised-salt', 1), qty: 60, cost: 1800 },
      ],
    },
    {
      poNumber: 'PO-WHGDG01-SEED-002',
      supplier: 'dairy',
      status: 'ORDERED',
      expectedInDays: 1,
      lines: [
        { code: sku('toned-milk', 2), qty: 80, cost: 4400 },
        { code: sku('fresh-curd', 1), qty: 40, cost: 2600 },
        { code: sku('cow-ghee', 1), qty: 12, cost: 27000 },
      ],
    },
    {
      poNumber: 'PO-WHGDG01-SEED-003',
      supplier: 'grain',
      status: 'PARTIALLY_RECEIVED',
      expectedInDays: -1,
      lines: [
        { code: sku('sona-masoori-rice', 1), qty: 30, cost: 32000, received: 30 },
        { code: sku('toor-dal', 2), qty: 40, cost: 13500, received: 20 },
        { code: sku('whole-wheat-atta', 1), qty: 25, cost: 20500, received: 0 },
      ],
    },
  ];

  let posCreated = 0;
  for (const po of pos) {
    if (await prisma.purchaseOrder.findUnique({ where: { poNumber: po.poNumber }, select: { id: true } })) continue;
    const lines = await Promise.all(po.lines.map(async (l) => ({ ...l, variantId: (await variant(l.code)).id })));
    const supplierId = supplierIds.get(po.supplier)!;
    await prisma.$transaction(async (tx) => {
      const items = lines.map((l) => ({ variantId: l.variantId, qty: l.qty, costPaise: l.cost, receivedQty: l.received ?? 0 }));
      const created = await tx.purchaseOrder.create({
        data: {
          poNumber: po.poNumber,
          warehouseId: gdg.id,
          supplierId,
          status: po.status,
          items: items as unknown as Prisma.InputJsonValue,
          totalPaise: items.reduce((s, i) => s + i.qty * i.costPaise, 0),
          expectedAt: new Date(now.getTime() + po.expectedInDays * DAY),
          createdById: suresh.id,
          createdAt: new Date(now.getTime() - 3 * DAY),
        },
      });
      // Received quantities exist physically: batch + INWARD ledger row through the stock service.
      for (const l of lines) {
        if (!l.received) continue;
        const exists = await tx.warehouseInventory.findUnique({ where: { warehouseId_variantId: { warehouseId: gdg.id, variantId: l.variantId } }, select: { id: true } });
        if (!exists) continue;
        const batch = await tx.inventoryBatch.create({
          data: {
            warehouseId: gdg.id,
            variantId: l.variantId,
            supplierId,
            batchNumber: `${po.poNumber.slice(-8)}-${l.code.slice(3)}`.slice(0, 40),
            quantity: l.received,
            remainingQty: l.received,
            costPaise: l.cost,
            mfgDate: new Date(now.getTime() - 20 * DAY),
            expiryDate: new Date(now.getTime() + 250 * DAY),
            receivedAt: new Date(now.getTime() - DAY),
          },
        });
        await adjustStock(
          tx,
          { sourceType: 'WAREHOUSE', warehouseId: gdg.id },
          { variantId: l.variantId, delta: l.received, type: 'INWARD', reason: `Inward ${po.poNumber} · batch ${batch.batchNumber}`, batchId: batch.id },
          suresh.id,
        );
      }
      await tx.auditLog.create({
        data: { actorId: suresh.id, actorRole: 'WAREHOUSE_MANAGER', action: 'PURCHASE_ORDER_CREATED', entityType: 'PurchaseOrder', entityId: created.id, after: { poNumber: po.poNumber, seed: true } },
      });
    });
    posCreated++;
  }
  console.log(`  purchase orders ${posCreated} new (${pos.length} total)`);

  // ── One transfer in transit WH-GDG-01 → WH-RON-01 ──
  const existingTransfer = await prisma.stockTransfer.findFirst({ where: { fromWarehouseId: gdg.id, toWarehouseId: ron.id, createdById: suresh.id } });
  if (!existingTransfer) {
    const lines = [
      { code: sku('cow-ghee', 1), qty: 4 },
      { code: sku('filter-coffee-powder', 1), qty: 5 },
    ];
    const resolved: Array<{ variantId: string; qty: number }> = [];
    for (const l of lines) {
      const v = await variant(l.code);
      const inv = await prisma.warehouseInventory.findUnique({ where: { warehouseId_variantId: { warehouseId: gdg.id, variantId: v.id } } });
      if (inv && inv.availableQty >= l.qty + 5) resolved.push({ variantId: v.id, qty: l.qty });
    }
    if (resolved.length) {
      await prisma.$transaction(async (tx) => {
        const t = await tx.stockTransfer.create({
          data: { fromWarehouseId: gdg.id, toWarehouseId: ron.id, status: 'IN_TRANSIT', items: resolved as unknown as Prisma.InputJsonValue, createdById: suresh.id },
        });
        for (const i of resolved) {
          await adjustStock(tx, { sourceType: 'WAREHOUSE', warehouseId: gdg.id }, { variantId: i.variantId, delta: -i.qty, type: 'TRANSFER_OUT', reason: `Transfer to WH-RON-01 (${t.id.slice(0, 8)})` }, suresh.id);
        }
      });
      console.log(`  stock transfer GDG → RON in transit (${resolved.length} lines)${mahesh ? ', to be received by Mahesh' : ''}`);
    }
  }
}
