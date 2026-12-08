import type { Request } from 'express';
import { Prisma } from '@prisma/client';
import type { ProductInput } from '@santhe/shared';
import { prisma, tx as transaction, type Tx } from '../../lib/prisma.js';
import { audit } from '../../lib/audit.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { parseCsvObjects } from '../../lib/csv.js';
import { adjustStock, type StockSource } from '../inventory/stock.service.js';
import { MAX_IMPORT_ROWS, parseInventoryCsvRow, validateInventoryCsvHeaders } from './inventory.csv.js';
import { assertListableVariant, readInventoryRow } from './listing.service.js';
import { slugify } from './report.utils.js';

// ───────────────────────────── Catalogue search ─────────────────────────────

/**
 * Global catalogue variants a shop can list (plus its own products), with the shop's current listing if any.
 * Other shops' private products never appear.
 */
export async function catalogSearch(shopId: string, q: string | undefined, page: number, pageSize: number) {
  const where: Prisma.ProductVariantWhereInput = {
    deletedAt: null,
    isActive: true,
    product: { deletedAt: null, status: 'ACTIVE', OR: [{ createdByShopId: null }, { createdByShopId: shopId }] },
    ...(q
      ? {
          OR: [
            { sku: { contains: q, mode: 'insensitive' } },
            { barcode: q },
            { product: { name: { contains: q, mode: 'insensitive' } } },
            { product: { nameKn: { contains: q } } },
            { product: { brand: { name: { contains: q, mode: 'insensitive' } } } },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.productVariant.findMany({
      where,
      orderBy: [{ product: { name: 'asc' } }, { unitValue: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        product: { select: { id: true, name: true, nameKn: true, images: true, createdByShopId: true, category: { select: { name: true } }, brand: { select: { name: true } } } },
        shopInventory: { where: { shopId }, select: { id: true, pricePaise: true, availableQty: true, isListed: true } },
      },
    }),
    prisma.productVariant.count({ where }),
  ]);
  return {
    rows: rows.map((v) => ({
      variantId: v.id,
      productId: v.product.id,
      productName: v.product.name,
      productNameKn: v.product.nameKn,
      variantLabel: v.label,
      sku: v.sku,
      barcode: v.barcode,
      imageUrl: v.product.images[0] ?? null,
      categoryName: v.product.category.name,
      brandName: v.product.brand?.name ?? null,
      mrpPaise: v.mrpPaise,
      basePricePaise: v.basePricePaise,
      ownProduct: v.product.createdByShopId === shopId,
      listing: v.shopInventory[0] ?? null,
    })),
    total,
  };
}

// ───────────────────────────── Own products ─────────────────────────────

const productInclude = {
  category: { select: { id: true, name: true } },
  brand: { select: { id: true, name: true } },
  variants: { where: { deletedAt: null }, orderBy: { unitValue: 'asc' as const } },
} satisfies Prisma.ProductInclude;

type ProductWithVariants = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

function toProductDTO(p: ProductWithVariants, listings: Map<string, { pricePaise: number; availableQty: number; isListed: boolean }>) {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    nameKn: p.nameKn,
    description: p.description,
    descriptionKn: p.descriptionKn,
    categoryId: p.categoryId,
    categoryName: p.category.name,
    brandId: p.brandId,
    brandName: p.brand?.name ?? null,
    images: p.images,
    tags: p.tags,
    isLocalSpecial: p.isLocalSpecial,
    isFestival: p.isFestival,
    status: p.status,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    variants: p.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      barcode: v.barcode,
      label: v.label,
      unit: v.unit,
      unitValue: v.unitValue,
      mrpPaise: v.mrpPaise,
      basePricePaise: v.basePricePaise,
      listing: listings.get(v.id) ?? null,
    })),
  };
}

async function listingsFor(shopId: string, variantIds: string[]) {
  const rows = await prisma.shopInventory.findMany({
    where: { shopId, variantId: { in: variantIds } },
    select: { variantId: true, pricePaise: true, availableQty: true, isListed: true },
  });
  return new Map(rows.map((r) => [r.variantId, r]));
}

export async function listOwnProducts(shopId: string, q: string | undefined, page: number, pageSize: number) {
  const where: Prisma.ProductWhereInput = {
    createdByShopId: shopId,
    deletedAt: null,
    ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { variants: { some: { sku: { contains: q, mode: 'insensitive' } } } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.product.findMany({ where, include: productInclude, orderBy: { updatedAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.product.count({ where }),
  ]);
  const listings = await listingsFor(shopId, rows.flatMap((p) => p.variants.map((v) => v.id)));
  return { rows: rows.map((p) => toProductDTO(p, listings)), total };
}

async function ownProduct(shopId: string, productId: string, db: Tx | typeof prisma = prisma) {
  const p = await db.product.findFirst({ where: { id: productId, createdByShopId: shopId, deletedAt: null }, include: productInclude });
  if (!p) throw notFound('Product');
  return p;
}

export async function getOwnProduct(shopId: string, productId: string) {
  const p = await ownProduct(shopId, productId);
  return toProductDTO(p, await listingsFor(shopId, p.variants.map((v) => v.id)));
}

async function uniqueSlug(tx: Tx, name: string) {
  const base = slugify(name);
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 6)}`;
    if (!(await tx.product.findUnique({ where: { slug: candidate }, select: { id: true } }))) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

async function assertCategoryBrand(tx: Tx, input: ProductInput) {
  const cat = await tx.category.findFirst({ where: { id: input.categoryId, deletedAt: null, isActive: true }, select: { id: true } });
  if (!cat) throw unprocessable('Choose a valid category', 'INVALID_CATEGORY');
  if (input.brandId) {
    const brand = await tx.brand.findFirst({ where: { id: input.brandId, deletedAt: null }, select: { id: true } });
    if (!brand) throw unprocessable('Choose a valid brand', 'INVALID_BRAND');
  }
}

/** SKU and barcode are globally unique; report a readable conflict instead of a raw P2002. */
async function assertVariantCodesFree(tx: Tx, variants: ProductInput['variants'], ignoreProductId?: string) {
  const skus = variants.map((v) => v.sku.trim());
  const barcodes = variants.map((v) => v.barcode?.trim()).filter((b): b is string => !!b);
  if (new Set(skus).size !== skus.length) throw unprocessable('Each variant needs a different SKU', 'DUPLICATE_SKU');
  if (new Set(barcodes).size !== barcodes.length) throw unprocessable('Each variant needs a different barcode', 'DUPLICATE_BARCODE');
  const taken = await tx.productVariant.findMany({
    where: { OR: [{ sku: { in: skus } }, ...(barcodes.length ? [{ barcode: { in: barcodes } }] : [])], ...(ignoreProductId ? { productId: { not: ignoreProductId } } : {}) },
    select: { sku: true, barcode: true },
  });
  if (taken.length) {
    const t = taken[0]!;
    throw conflict(skus.includes(t.sku) ? `SKU ${t.sku} is already used by another product` : `Barcode ${t.barcode} is already used by another product`, 'CODE_TAKEN');
  }
}

function variantData(v: ProductInput['variants'][number]) {
  return {
    sku: v.sku.trim(),
    barcode: v.barcode?.trim() || null,
    label: v.label,
    unit: v.unit,
    unitValue: v.unitValue,
    mrpPaise: v.mrpPaise,
    basePricePaise: Math.min(v.basePricePaise, v.mrpPaise),
  };
}

function productData(input: ProductInput) {
  return {
    name: input.name,
    nameKn: input.nameKn ?? null,
    description: input.description ?? null,
    descriptionKn: input.descriptionKn ?? null,
    categoryId: input.categoryId,
    brandId: input.brandId ?? null,
    images: input.images,
    tags: input.tags,
    isLocalSpecial: input.isLocalSpecial,
    isFestival: input.isFestival,
    searchKeywords: [input.name, input.nameKn, ...input.tags].filter(Boolean).join(' ').toLowerCase(),
  };
}

function rethrowUnique(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw conflict('A SKU or barcode is already in use', 'CODE_TAKEN');
  throw err;
}

/**
 * A shop creates its own product. Every variant gets a listing in this shop at the base price with 0 stock
 * (stock is then added from the inventory screen, which writes the ledger).
 */
export async function createOwnProduct(shopId: string, actorId: string, input: ProductInput, req?: Request) {
  try {
    const id = await transaction(async (tx) => {
      await assertCategoryBrand(tx, input);
      await assertVariantCodesFree(tx, input.variants);
      const slug = await uniqueSlug(tx, input.name);
      const product = await tx.product.create({
        data: { ...productData(input), slug, status: 'ACTIVE', createdByShopId: shopId, variants: { create: input.variants.map(variantData) } },
        include: { variants: true },
      });
      for (const v of product.variants) {
        await tx.shopInventory.create({ data: { shopId, variantId: v.id, pricePaise: v.basePricePaise, availableQty: 0, isListed: true } });
      }
      await audit({ req, actorId, action: 'SHOP_PRODUCT_CREATED', entityType: 'Product', entityId: product.id, after: { shopId, name: product.name, skus: product.variants.map((v) => v.sku) } }, tx);
      return product.id;
    });
    return getOwnProduct(shopId, id);
  } catch (err) {
    rethrowUnique(err);
  }
}

/**
 * Update an own product. Variants matched by id are updated; new ones are created and listed;
 * variants missing from the payload are soft-deleted and unlisted.
 */
export async function updateOwnProduct(shopId: string, actorId: string, productId: string, input: ProductInput, req?: Request) {
  try {
    await transaction(async (tx) => {
      const before = await ownProduct(shopId, productId, tx);
      await assertCategoryBrand(tx, input);
      await assertVariantCodesFree(tx, input.variants, productId);
      const existingIds = new Set(before.variants.map((v) => v.id));
      for (const v of input.variants) if (v.id && !existingIds.has(v.id)) throw notFound('Variant');

      await tx.product.update({ where: { id: productId }, data: productData(input) });
      const keep = new Set<string>();
      for (const v of input.variants) {
        if (v.id) {
          keep.add(v.id);
          await tx.productVariant.update({ where: { id: v.id }, data: variantData(v) });
        } else {
          const created = await tx.productVariant.create({ data: { ...variantData(v), productId } });
          keep.add(created.id);
          await tx.shopInventory.create({ data: { shopId, variantId: created.id, pricePaise: created.basePricePaise, availableQty: 0, isListed: true } });
        }
      }
      const removed = before.variants.filter((v) => !keep.has(v.id)).map((v) => v.id);
      if (removed.length) {
        // Free the codes for reuse while keeping history rows intact.
        for (const id of removed) {
          const v = before.variants.find((x) => x.id === id)!;
          await tx.productVariant.update({ where: { id }, data: { deletedAt: new Date(), isActive: false, sku: `${v.sku}~del~${Date.now().toString(36)}`, barcode: null } });
        }
        await tx.shopInventory.updateMany({ where: { variantId: { in: removed } }, data: { isListed: false } });
      }
      // Listings must never sit above a lowered MRP.
      for (const v of input.variants) {
        await tx.shopInventory.updateMany({ where: { shopId, variant: { sku: v.sku.trim() }, pricePaise: { gt: v.mrpPaise } }, data: { pricePaise: v.mrpPaise } });
      }
      await audit(
        {
          req,
          actorId,
          action: 'SHOP_PRODUCT_UPDATED',
          entityType: 'Product',
          entityId: productId,
          before: { name: before.name, variants: before.variants.map((v) => ({ id: v.id, sku: v.sku, mrpPaise: v.mrpPaise })) },
          after: { name: input.name, variants: input.variants.map((v) => ({ id: v.id, sku: v.sku, mrpPaise: v.mrpPaise })), removed },
        },
        tx,
      );
    });
    return getOwnProduct(shopId, productId);
  } catch (err) {
    rethrowUnique(err);
  }
}

/** Soft delete: the product disappears from the catalogue and every listing of it is unlisted. */
export async function deleteOwnProduct(shopId: string, actorId: string, productId: string, req?: Request) {
  await transaction(async (tx) => {
    const p = await ownProduct(shopId, productId, tx);
    const now = new Date();
    await tx.product.update({ where: { id: productId }, data: { deletedAt: now, status: 'INACTIVE' } });
    await tx.productVariant.updateMany({ where: { productId }, data: { isActive: false } });
    await tx.shopInventory.updateMany({ where: { variantId: { in: p.variants.map((v) => v.id) } }, data: { isListed: false } });
    await audit({ req, actorId, action: 'SHOP_PRODUCT_DELETED', entityType: 'Product', entityId: productId, before: { name: p.name, status: p.status } }, tx);
  });
}

// ───────────────────────────── CSV ─────────────────────────────

export async function inventoryExportRows(shopId: string) {
  const rows = await prisma.shopInventory.findMany({
    where: { shopId, variant: { deletedAt: null } },
    orderBy: { variant: { product: { name: 'asc' } } },
    include: { variant: { select: { sku: true, barcode: true, label: true, mrpPaise: true, product: { select: { name: true } } } } },
  });
  return rows.map((r) => ({
    sku: r.variant.sku,
    product: r.variant.product.name,
    variant: r.variant.label,
    barcode: r.variant.barcode ?? '',
    mrp: (r.variant.mrpPaise / 100).toFixed(2),
    price: (r.pricePaise / 100).toFixed(2),
    discount_pct: (r.discountBps / 100).toString(),
    stock: r.availableQty,
    reserved: r.reservedQty,
    low_stock_at: r.lowStockAt,
    listed: r.isListed ? 'yes' : 'no',
  }));
}

export interface ImportResult {
  row: number;
  sku: string;
  status: 'updated' | 'error';
  message: string;
}

/**
 * CSV import. Every row is validated and processed in its own transaction so one bad row does not block the
 * rest. Stock is a target quantity; the difference is applied through adjustStock as ADJUSTMENT "CSV import".
 * A SKU not yet listed in the shop is listed if the row has a price.
 */
export async function importInventoryCsv(shopId: string, actorId: string, csv: string, req?: Request) {
  let parsed: ReturnType<typeof parseCsvObjects>;
  try {
    parsed = parseCsvObjects(csv);
  } catch (err) {
    throw unprocessable((err as Error).message, 'CSV_INVALID');
  }
  const headerError = validateInventoryCsvHeaders(parsed.headers);
  if (headerError) throw unprocessable(headerError, 'CSV_INVALID');
  if (parsed.rows.length === 0) throw unprocessable('The CSV has no data rows', 'CSV_EMPTY');
  if (parsed.rows.length > MAX_IMPORT_ROWS) throw unprocessable(`Import at most ${MAX_IMPORT_ROWS} rows at a time`, 'CSV_TOO_LARGE');

  const src: StockSource = { sourceType: 'SHOP', shopId };
  const results: ImportResult[] = [];
  const seen = new Set<string>();
  let unchanged = 0;

  for (const { row, values } of parsed.rows) {
    const p = parseInventoryCsvRow(values);
    if (!p.ok) {
      results.push({ row, sku: p.sku, status: 'error', message: p.message });
      continue;
    }
    const r = p.value;
    const key = r.sku.toLowerCase();
    if (seen.has(key)) {
      results.push({ row, sku: r.sku, status: 'error', message: 'This SKU appears more than once in the file' });
      continue;
    }
    seen.add(key);
    try {
      const variant = await prisma.productVariant.findFirst({ where: { sku: { equals: r.sku, mode: 'insensitive' }, deletedAt: null }, select: { id: true } });
      if (!variant) throw unprocessable('Unknown SKU', 'UNKNOWN_SKU');
      const v = await assertListableVariant(src, variant.id).catch(() => {
        throw unprocessable('This SKU cannot be listed by your shop', 'NOT_LISTABLE');
      });
      if (r.pricePaise !== undefined && r.pricePaise > v.mrpPaise) throw unprocessable(`Price is above the MRP (₹${(v.mrpPaise / 100).toFixed(2)})`, 'PRICE_ABOVE_MRP');

      const status = await transaction(async (tx) => {
        const before = await readInventoryRow(src, v.id, tx);
        if (!before && r.pricePaise === undefined) throw unprocessable('Not listed in your shop yet – add a price to list it', 'NEEDS_PRICE');
        const fields: Prisma.ShopInventoryUpdateInput = {};
        if (r.pricePaise !== undefined) fields.pricePaise = r.pricePaise;
        if (r.discountBps !== undefined) fields.discountBps = r.discountBps;
        if (r.listed !== undefined) fields.isListed = r.listed;
        if (!before) {
          await tx.shopInventory.create({
            data: { shopId, variantId: v.id, pricePaise: r.pricePaise!, discountBps: r.discountBps ?? 0, isListed: r.listed ?? true, availableQty: 0 },
          });
        } else if (Object.keys(fields).length) {
          await tx.shopInventory.update({ where: { shopId_variantId: { shopId, variantId: v.id } }, data: fields });
        }
        const current = before?.availableQty ?? 0;
        if (r.stock !== undefined && r.stock !== current) {
          await adjustStock(tx, src, { variantId: v.id, delta: r.stock - current, type: before ? 'ADJUSTMENT' : 'INWARD', reason: 'CSV import' }, actorId);
        }
        const after = (await readInventoryRow(src, v.id, tx))!;
        const changed =
          !before ||
          before.pricePaise !== after.pricePaise ||
          before.discountBps !== after.discountBps ||
          before.isListed !== after.isListed ||
          before.availableQty !== after.availableQty;
        if (!changed) return 'unchanged' as const;
        await audit(
          {
            req,
            actorId,
            action: before ? 'LISTING_UPDATED' : 'LISTING_CREATED',
            entityType: 'ShopInventory',
            entityId: after.id,
            before: before ? { pricePaise: before.pricePaise, discountBps: before.discountBps, isListed: before.isListed, availableQty: before.availableQty } : null,
            after: { pricePaise: after.pricePaise, discountBps: after.discountBps, isListed: after.isListed, availableQty: after.availableQty, via: 'CSV import' },
          },
          tx,
        );
        return before ? ('updated' as const) : ('created' as const);
      });
      results.push({ row, sku: r.sku, status: 'updated', message: status === 'unchanged' ? 'No changes' : status === 'created' ? 'Listed in your shop' : 'Updated' });
      if (status === 'unchanged') unchanged++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update this row';
      results.push({ row, sku: r.sku, status: 'error', message: msg });
    }
  }
  return {
    total: results.length,
    updated: results.filter((r) => r.status === 'updated').length - unchanged,
    unchanged,
    errors: results.filter((r) => r.status === 'error').length,
    results,
  };
}
