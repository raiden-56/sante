import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { PERMISSIONS, brandSchema, categorySchema, paginationQuery, productSchema } from '@santhe/shared';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, pageArgs, paged, query } from '../../lib/http.js';
import { prisma, tx, type Tx } from '../../lib/prisma.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { boolQuery, idParam, param, reasonBody } from './admin.common.js';
import { slugify, uniqueSlug } from './admin.utils.js';

export const catalogRouter = Router();
const canManage = requirePermission(PERMISSIONS.CATALOG_MANAGE);

const pick = (obj: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.map((k) => [k, obj[k]]));

// ── Categories ──

catalogRouter.get('/categories', canManage, validate({ query: z.object({ q: z.string().max(60).optional(), active: boolQuery }) }), async (req, res) => {
  const q = query<{ q?: string; active?: boolean }>(req);
  const where: Prisma.CategoryWhereInput = { deletedAt: null };
  if (q.active !== undefined) where.isActive = q.active;
  if (q.q) where.OR = [{ name: { contains: q.q, mode: 'insensitive' } }, { slug: { contains: q.q } }];
  const rows = await prisma.category.findMany({
    where,
    orderBy: [{ parentId: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
    include: { parent: { select: { name: true } }, _count: { select: { products: { where: { deletedAt: null } }, children: { where: { deletedAt: null } } } } },
  });
  ok(
    res,
    rows.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      nameKn: c.nameKn,
      parentId: c.parentId,
      parentName: c.parent?.name ?? null,
      imageUrl: c.imageUrl,
      sortOrder: c.sortOrder,
      isActive: c.isActive,
      commissionBps: c.commissionBps,
      taxBps: c.taxBps,
      productCount: c._count.products,
      childCount: c._count.children,
    })),
  );
});

const categoryBody = categorySchema.extend({ imageUrl: z.string().max(500).optional().nullable() });

async function assertParent(id: string | null | undefined, selfId: string | null, db: Tx) {
  if (!id) return;
  if (id === selfId) throw unprocessable('A category cannot be its own parent', 'INVALID_PARENT');
  const p = await db.category.findFirst({ where: { id, deletedAt: null } });
  if (!p) throw unprocessable('Parent category not found', 'INVALID_PARENT');
  if (p.parentId) throw unprocessable('Only two category levels are supported', 'INVALID_PARENT');
}

catalogRouter.post('/categories', canManage, validate({ body: categoryBody }), async (req, res) => {
  const body = req.body as z.infer<typeof categoryBody>;
  const created = await tx(async (db) => {
    await assertParent(body.parentId, null, db);
    if (await db.category.findUnique({ where: { slug: body.slug } })) throw conflict('This slug is already used', 'DUPLICATE_SLUG');
    const c = await db.category.create({ data: body });
    await audit({ req, action: 'CATEGORY_CREATED', entityType: 'Category', entityId: c.id, after: body }, db);
    return c;
  });
  ok(res, created, 201);
});

catalogRouter.patch('/categories/:id', canManage, validate({ params: idParam, body: categoryBody.partial() }), async (req, res) => {
  const id = param(req, 'id');
  const body = req.body as Partial<z.infer<typeof categoryBody>>;
  const updated = await tx(async (db) => {
    const c = await db.category.findFirst({ where: { id, deletedAt: null } });
    if (!c) throw notFound('Category');
    if (body.parentId !== undefined) await assertParent(body.parentId, id, db);
    if (body.slug && body.slug !== c.slug && (await db.category.findUnique({ where: { slug: body.slug } }))) throw conflict('This slug is already used', 'DUPLICATE_SLUG');
    const u = await db.category.update({ where: { id }, data: body });
    await audit({ req, action: 'CATEGORY_UPDATED', entityType: 'Category', entityId: id, before: pick(c, Object.keys(body)), after: body }, db);
    return u;
  });
  ok(res, updated);
});

catalogRouter.delete('/categories/:id', canManage, validate({ params: idParam, body: reasonBody }), async (req, res) => {
  const id = param(req, 'id');
  const { reason } = req.body as z.infer<typeof reasonBody>;
  await tx(async (db) => {
    const c = await db.category.findFirst({ where: { id, deletedAt: null } });
    if (!c) throw notFound('Category');
    const [products, children] = await Promise.all([
      db.product.count({ where: { categoryId: id, deletedAt: null } }),
      db.category.count({ where: { parentId: id, deletedAt: null } }),
    ]);
    if (products || children) throw conflict('Move or delete its products and sub-categories first', 'CATEGORY_IN_USE', { products, children });
    await db.category.update({ where: { id }, data: { deletedAt: new Date(), isActive: false, slug: `${c.slug}--deleted-${Date.now().toString(36)}` } });
    await audit({ req, action: 'CATEGORY_DELETED', entityType: 'Category', entityId: id, before: { slug: c.slug, name: c.name }, after: { reason } }, db);
  });
  ok(res, { id, deleted: true });
});

// ── Brands ──

catalogRouter.get('/brands', canManage, validate({ query: paginationQuery.extend({ local: boolQuery }) }), async (req, res) => {
  const q = query<z.infer<typeof paginationQuery> & { local?: boolean }>(req);
  const where: Prisma.BrandWhereInput = { deletedAt: null };
  if (q.local !== undefined) where.isLocal = q.local;
  if (q.q) where.OR = [{ name: { contains: q.q, mode: 'insensitive' } }, { slug: { contains: q.q } }];
  const [rows, total] = await Promise.all([
    prisma.brand.findMany({ where, orderBy: { name: 'asc' }, include: { _count: { select: { products: { where: { deletedAt: null } } } } }, ...pageArgs(q.page, q.pageSize) }),
    prisma.brand.count({ where }),
  ]);
  paged(res, rows.map((b) => ({ id: b.id, slug: b.slug, name: b.name, logoUrl: b.logoUrl, isLocal: b.isLocal, productCount: b._count.products })), q.page, q.pageSize, total);
});

const brandBody = brandSchema.extend({ logoUrl: z.string().max(500).optional().nullable() });

catalogRouter.post('/brands', canManage, validate({ body: brandBody }), async (req, res) => {
  const body = req.body as z.infer<typeof brandBody>;
  const created = await tx(async (db) => {
    if (await db.brand.findUnique({ where: { slug: body.slug } })) throw conflict('This slug is already used', 'DUPLICATE_SLUG');
    const b = await db.brand.create({ data: body });
    await audit({ req, action: 'BRAND_CREATED', entityType: 'Brand', entityId: b.id, after: body }, db);
    return b;
  });
  ok(res, created, 201);
});

catalogRouter.patch('/brands/:id', canManage, validate({ params: idParam, body: brandBody.partial() }), async (req, res) => {
  const id = param(req, 'id');
  const body = req.body as Partial<z.infer<typeof brandBody>>;
  const updated = await tx(async (db) => {
    const b = await db.brand.findFirst({ where: { id, deletedAt: null } });
    if (!b) throw notFound('Brand');
    if (body.slug && body.slug !== b.slug && (await db.brand.findUnique({ where: { slug: body.slug } }))) throw conflict('This slug is already used', 'DUPLICATE_SLUG');
    const u = await db.brand.update({ where: { id }, data: body });
    await audit({ req, action: 'BRAND_UPDATED', entityType: 'Brand', entityId: id, before: pick(b, Object.keys(body)), after: body }, db);
    return u;
  });
  ok(res, updated);
});

catalogRouter.delete('/brands/:id', canManage, validate({ params: idParam, body: reasonBody }), async (req, res) => {
  const id = param(req, 'id');
  const { reason } = req.body as z.infer<typeof reasonBody>;
  await tx(async (db) => {
    const b = await db.brand.findFirst({ where: { id, deletedAt: null } });
    if (!b) throw notFound('Brand');
    const products = await db.product.count({ where: { brandId: id, deletedAt: null } });
    if (products) throw conflict(`${products} products still use this brand`, 'BRAND_IN_USE', { products });
    await db.brand.update({ where: { id }, data: { deletedAt: new Date(), slug: `${b.slug}--deleted-${Date.now().toString(36)}` } });
    await audit({ req, action: 'BRAND_DELETED', entityType: 'Brand', entityId: id, before: { slug: b.slug, name: b.name }, after: { reason } }, db);
  });
  ok(res, { id, deleted: true });
});

// ── Products ──

const productListQuery = paginationQuery.extend({
  categoryId: z.string().uuid().optional(),
  brandId: z.string().uuid().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'PENDING_APPROVAL']).optional(),
  shopCreated: boolQuery,
});

const productInclude = {
  category: { select: { id: true, name: true } },
  brand: { select: { id: true, name: true } },
  createdByShop: { select: { id: true, name: true } },
  variants: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.ProductInclude;

type ProductFull = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

function productDetail(p: ProductFull) {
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
    createdByShop: p.createdByShop,
    rating: p.rating,
    ratingCount: p.ratingCount,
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
      isActive: v.isActive,
    })),
  };
}

catalogRouter.get('/products', canManage, validate({ query: productListQuery }), async (req, res) => {
  const q = query<z.infer<typeof productListQuery>>(req);
  const where: Prisma.ProductWhereInput = { deletedAt: null };
  if (q.categoryId) where.OR = [{ categoryId: q.categoryId }, { category: { parentId: q.categoryId } }];
  if (q.brandId) where.brandId = q.brandId;
  if (q.status) where.status = q.status;
  if (q.shopCreated !== undefined) where.createdByShopId = q.shopCreated ? { not: null } : null;
  if (q.q) {
    where.AND = [
      {
        OR: [
          { name: { contains: q.q, mode: 'insensitive' } },
          { nameKn: { contains: q.q } },
          { slug: { contains: q.q.toLowerCase() } },
          { variants: { some: { OR: [{ sku: { contains: q.q, mode: 'insensitive' } }, { barcode: q.q }] } } },
        ],
      },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.product.findMany({
      where,
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
      include: { category: { select: { name: true } }, brand: { select: { name: true } }, createdByShop: { select: { name: true } }, _count: { select: { variants: { where: { deletedAt: null } } } } },
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.product.count({ where }),
  ]);
  paged(
    res,
    rows.map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      nameKn: p.nameKn,
      categoryName: p.category.name,
      brandName: p.brand?.name ?? null,
      status: p.status,
      imageUrl: p.images[0] ?? null,
      variantCount: p._count.variants,
      createdByShopName: p.createdByShop?.name ?? null,
      isLocalSpecial: p.isLocalSpecial,
      updatedAt: p.updatedAt.toISOString(),
    })),
    q.page,
    q.pageSize,
    total,
  );
});

catalogRouter.get('/products/:id', canManage, validate({ params: idParam }), async (req, res) => {
  const p = await prisma.product.findFirst({ where: { id: param(req, 'id'), deletedAt: null }, include: productInclude });
  if (!p) throw notFound('Product');
  ok(res, productDetail(p));
});

async function assertCatalogRefs(db: Tx, categoryId?: string, brandId?: string | null) {
  if (categoryId && !(await db.category.findFirst({ where: { id: categoryId, deletedAt: null } }))) throw unprocessable('Category not found', 'INVALID_CATEGORY');
  if (brandId && !(await db.brand.findFirst({ where: { id: brandId, deletedAt: null } }))) throw unprocessable('Brand not found', 'INVALID_BRAND');
}

async function assertSkus(db: Tx, variants: Array<{ id?: string; sku: string; barcode?: string | null }>) {
  const skus = variants.map((v) => v.sku);
  if (new Set(skus).size !== skus.length) throw unprocessable('Each variant needs a different SKU', 'DUPLICATE_SKU');
  const clashes = await db.productVariant.findMany({ where: { sku: { in: skus } }, select: { id: true, sku: true } });
  const ownIds = new Set(variants.map((v) => v.id).filter(Boolean));
  const bad = clashes.filter((c) => !ownIds.has(c.id));
  if (bad.length) throw conflict(`SKU already in use: ${bad.map((b) => b.sku).join(', ')}`, 'DUPLICATE_SKU');
  const barcodes = variants.map((v) => v.barcode).filter((b): b is string => !!b);
  if (barcodes.length) {
    const bc = await db.productVariant.findMany({ where: { barcode: { in: barcodes } }, select: { id: true, barcode: true } });
    const badBc = bc.filter((c) => !ownIds.has(c.id));
    if (badBc.length) throw conflict(`Barcode already in use: ${badBc.map((b) => b.barcode).join(', ')}`, 'DUPLICATE_BARCODE');
  }
}

async function freeSlug(db: Tx, name: string, exceptId?: string) {
  const base = slugify(name, 'product');
  const taken = await db.product.findMany({ where: { slug: { startsWith: base }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { slug: true } });
  return uniqueSlug(base, taken.map((t) => t.slug));
}

const keywords = (p: { name: string; nameKn?: string | null; tags?: string[] }) => [p.name, p.nameKn ?? '', ...(p.tags ?? [])].join(' ').toLowerCase().trim();

catalogRouter.post('/products', canManage, validate({ body: productSchema }), async (req, res) => {
  const body = req.body as z.infer<typeof productSchema>;
  const created = await tx(async (db) => {
    await assertCatalogRefs(db, body.categoryId, body.brandId);
    await assertSkus(db, body.variants);
    const slug = await freeSlug(db, body.name);
    const { variants, ...rest } = body;
    const p = await db.product.create({
      data: {
        ...rest,
        slug,
        searchKeywords: keywords(body),
        status: 'ACTIVE',
        variants: { create: variants.map(({ id: _id, ...v }) => ({ ...v, barcode: v.barcode || null })) },
      },
      include: productInclude,
    });
    await audit({ req, action: 'PRODUCT_CREATED', entityType: 'Product', entityId: p.id, after: { ...rest, slug, variants: variants.map((v) => v.sku) } }, db);
    return p;
  });
  ok(res, productDetail(created), 201);
});

/**
 * Partial update. When `variants` is sent it is the full list: variants with an id are updated,
 * new ones created, and omitted ones deactivated (never hard-deleted – orders reference them).
 */
catalogRouter.patch('/products/:id', canManage, validate({ params: idParam, body: productSchema.partial() }), async (req, res) => {
  const id = param(req, 'id');
  const body = req.body as Partial<z.infer<typeof productSchema>>;
  const updated = await tx(async (db) => {
    const p = await db.product.findFirst({ where: { id, deletedAt: null }, include: productInclude });
    if (!p) throw notFound('Product');
    await assertCatalogRefs(db, body.categoryId, body.brandId);
    const { variants, ...rest } = body;
    const data: Prisma.ProductUpdateInput = { ...rest } as Prisma.ProductUpdateInput;
    if (rest.name && rest.name !== p.name) data.slug = await freeSlug(db, rest.name, id);
    if (rest.name || rest.nameKn !== undefined || rest.tags) {
      data.searchKeywords = keywords({ name: rest.name ?? p.name, nameKn: rest.nameKn !== undefined ? rest.nameKn : p.nameKn, tags: rest.tags ?? p.tags });
    }
    if (rest.categoryId) data.category = { connect: { id: rest.categoryId } };
    if (rest.brandId !== undefined) data.brand = rest.brandId ? { connect: { id: rest.brandId } } : { disconnect: true };
    delete (data as Record<string, unknown>).categoryId;
    delete (data as Record<string, unknown>).brandId;
    await db.product.update({ where: { id }, data });

    if (variants) {
      const ownIds = new Set(p.variants.map((v) => v.id));
      for (const v of variants) if (v.id && !ownIds.has(v.id)) throw unprocessable('Variant does not belong to this product', 'INVALID_VARIANT');
      await assertSkus(db, variants);
      const keep = new Set<string>();
      for (const { id: vid, ...v } of variants) {
        if (vid) {
          await db.productVariant.update({ where: { id: vid }, data: { ...v, barcode: v.barcode || null, isActive: true } });
          keep.add(vid);
        } else {
          const nv = await db.productVariant.create({ data: { ...v, barcode: v.barcode || null, productId: id } });
          keep.add(nv.id);
        }
      }
      const drop = p.variants.filter((v) => !keep.has(v.id)).map((v) => v.id);
      if (drop.length) await db.productVariant.updateMany({ where: { id: { in: drop } }, data: { isActive: false } });
    }
    await audit(
      {
        req,
        action: 'PRODUCT_UPDATED',
        entityType: 'Product',
        entityId: id,
        before: { ...pick(p as unknown as Record<string, unknown>, Object.keys(rest)), variants: variants ? p.variants.map((v) => ({ sku: v.sku, mrpPaise: v.mrpPaise, basePricePaise: v.basePricePaise })) : undefined },
        after: { ...rest, variants: variants?.map((v) => ({ sku: v.sku, mrpPaise: v.mrpPaise, basePricePaise: v.basePricePaise })) },
      },
      db,
    );
    return db.product.findUniqueOrThrow({ where: { id }, include: productInclude });
  });
  ok(res, productDetail(updated));
});

const statusBody = z
  .object({ status: z.enum(['ACTIVE', 'INACTIVE', 'PENDING_APPROVAL']), reason: z.string().trim().max(500).optional() })
  .refine((v) => v.status === 'ACTIVE' || (v.reason && v.reason.length >= 5), { message: 'A reason is required', path: ['reason'] });

/** Activate / deactivate / send back for approval (e.g. retailer-created products). */
catalogRouter.patch('/products/:id/status', canManage, validate({ params: idParam, body: statusBody }), async (req, res) => {
  const id = param(req, 'id');
  const { status, reason } = req.body as z.infer<typeof statusBody>;
  const updated = await tx(async (db) => {
    const p = await db.product.findFirst({ where: { id, deletedAt: null } });
    if (!p) throw notFound('Product');
    if (p.status === status) return p;
    const u = await db.product.update({ where: { id }, data: { status } });
    await audit({ req, action: `PRODUCT_${status}`, entityType: 'Product', entityId: id, before: { status: p.status }, after: { status, reason: reason ?? null } }, db);
    return u;
  });
  ok(res, { id: updated.id, status: updated.status });
});
