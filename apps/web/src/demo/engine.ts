import {
  ORDER_TRANSITIONS,
  calculatePricing,
  canTransitionOrder,
  type AddressDTO,
  type AssignmentDTO,
  type CartDTO,
  type CartItemDTO,
  type CouponRule,
  type OfferDTO,
  type OrderDetailDTO,
  type OrderStatus,
  type OrderSummaryDTO,
  type PaymentDTO,
  type RoleCode,
} from '@santhe/shared';
import { BASE, type DemoRole } from './config';
import { lookup } from './fixtures';

/**
 * In-browser simulation of the SANTHE order journey for the guest demo.
 * Prices use the shared pricing engine; transitions use the shared order state machine, so the
 * demo behaves like the real API. State lives in localStorage (per visitor) and can be reset.
 */

export interface DemoMeta {
  customer: { id: string; name: string; phone: string | null };
  shopId: string | null;
  warehouseId: string | null;
  rider: { id: string; name: string; phone: string | null; vehicleNumber: string };
}

interface CartLine {
  id: string;
  variantId: string;
  quantity: number;
  savedForLater: boolean;
}
interface DemoCart {
  id: string;
  sourceType: 'SHOP' | 'WAREHOUSE';
  sourceId: string;
  couponCode: string | null;
  items: CartLine[];
}
interface DemoAssignment {
  id: string;
  status: 'OFFERED' | 'ACCEPTED' | 'PICKED_UP' | 'DELIVERED' | 'REJECTED';
  offeredAt: string;
}
interface DemoOrder {
  detail: OrderDetailDTO;
  shopId: string | null;
  warehouseId: string | null;
  otp: string;
  idempotencyKey: string;
  assignment: DemoAssignment | null;
}
interface State {
  carts: DemoCart[];
  orders: DemoOrder[];
  riderOnline: boolean;
}

const STATE_KEY = 'santhe:demoState';
const ZONE = { baseDeliveryFeePaise: 2500, perKmFeePaise: 500, freeDeliveryAbovePaise: 19900, minOrderPaise: 9900, handlingFeePaise: 500 };
const COUPONS: Array<CouponRule & { sourceType?: 'SHOP' }> = [
  { code: 'WELCOME50', type: 'FLAT', valueBps: 0, flatPaise: 5000, maxDiscountPaise: null, minOrderPaise: 24900 },
  { code: 'SANTHE10', type: 'PERCENT', valueBps: 1000, flatPaise: 0, maxDiscountPaise: 7500, minOrderPaise: 14900 },
  { code: 'FREEDEL', type: 'FREE_DELIVERY', valueBps: 0, flatPaise: 0, maxDiscountPaise: null, minOrderPaise: 9900 },
  { code: 'LOCAL15', type: 'PERCENT', valueBps: 1500, flatPaise: 0, maxDiscountPaise: 10000, minOrderPaise: 19900, sourceType: 'SHOP' },
];
const RIDER_EARNING = 3000;

export class DemoError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();

function loadState(): State {
  try {
    const s = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null') as State | null;
    if (s && Array.isArray(s.carts) && Array.isArray(s.orders)) return s;
  } catch {
    /* ignore */
  }
  return { carts: [], orders: [], riderOnline: false };
}
let state = loadState();
function save() {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    /* storage full or blocked: the demo still works for this page view */
  }
}
export function resetDemoState() {
  state = { carts: [], orders: [], riderOnline: false };
  save();
}

// ───────────── Offer index (built from recorded catalogue responses) ─────────────

interface ProductMeta {
  productId: string;
  slug: string;
  name: string;
  nameKn: string | null;
  imageUrl: string | null;
  categorySlug: string;
}
const offers = new Map<string, { offer: OfferDTO; product: ProductMeta }>();
const sourceNames = new Map<string, string>();
const merchants = new Map<string, PaymentDTO['merchant']>();
/** SKU, barcode and bin per variant, from recorded catalogue variants and warehouse inventory rows. */
const variantInfo = new Map<string, { sku?: string; barcode?: string | null; binLocation?: string | null }>();

function noteVariant(id: unknown, info: { sku?: unknown; barcode?: unknown; binLocation?: unknown }) {
  if (typeof id !== 'string') return;
  const cur = variantInfo.get(id) ?? {};
  if (typeof info.sku === 'string') cur.sku = info.sku;
  if (typeof info.barcode === 'string') cur.barcode = info.barcode;
  if (typeof info.binLocation === 'string') cur.binLocation = info.binLocation;
  variantInfo.set(id, cur);
}

/** Same aisle-rack-shelf format as the seed's bins, for variants whose inventory row was not recorded. */
function standInBin(variantId: string): string {
  let h = 0;
  for (const c of variantId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const i = h % 144;
  return `${String.fromCharCode(65 + Math.floor(i / 24))}1-${String((Math.floor(i / 4) % 6) + 1).padStart(2, '0')}-${(i % 4) + 1}`;
}

function pickLine<T extends { variantId: string }>(i: T) {
  const info = variantInfo.get(i.variantId);
  return {
    ...i,
    sku: info?.sku ?? i.variantId.slice(0, 8),
    barcode: info?.barcode ?? null,
    binLocation: info?.binLocation ?? standInBin(i.variantId),
  };
}

export function indexFixture(fixture: Record<string, unknown>) {
  const visit = (v: unknown) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach(visit);
    const o = v as Record<string, unknown>;
    // warehouse inventory rows carry variantId + sku/barcode/bin; product details carry variants[] with sku
    if (typeof o.variantId === 'string' && ('sku' in o || 'binLocation' in o)) noteVariant(o.variantId, o);
    if (Array.isArray(o.variants)) for (const pv of o.variants as Record<string, unknown>[]) if (pv && 'sku' in pv) noteVariant(pv.id, pv);
    if (typeof o.slug === 'string' && typeof o.name === 'string' && ('offer' in o || 'offers' in o)) {
      const product: ProductMeta = {
        productId: String(o.id),
        slug: o.slug,
        name: o.name,
        nameKn: (o.nameKn as string | null) ?? null,
        imageUrl: (o.imageUrl as string | null) ?? null,
        categorySlug: String(o.categorySlug ?? (o.category as { slug?: string } | undefined)?.slug ?? ''),
      };
      const list = [...((o.offers as OfferDTO[] | undefined) ?? []), ...(o.offer ? [o.offer as OfferDTO] : [])];
      for (const off of list) {
        offers.set(`${off.sourceId}|${off.variantId}`, { offer: off, product });
        sourceNames.set(off.sourceId, off.sourceName);
      }
    }
    // remember each store's verified merchant QR from recorded order details
    if (o.payment && typeof o.sourceName === 'string') {
      const p = o.payment as PaymentDTO;
      if (p.merchant) merchants.set(o.sourceName, p.merchant);
    }
    Object.values(o).forEach(visit);
  };
  visit(fixture);
}

// ───────────── Helpers ─────────────

function relationFor(role: DemoRole, order: DemoOrder, meta: DemoMeta): RoleCode | null {
  switch (role) {
    case 'customer':
      return 'CUSTOMER';
    case 'retailer':
      return order.shopId && order.shopId === meta.shopId ? 'RETAILER' : null;
    case 'warehouse':
      return order.warehouseId && order.warehouseId === meta.warehouseId ? 'WAREHOUSE_MANAGER' : null;
    case 'delivery':
      return order.assignment && order.assignment.status !== 'REJECTED' ? 'DELIVERY_PARTNER' : null;
    case 'admin':
      return 'SUPER_ADMIN';
  }
}

const DEDICATED: OrderStatus[] = ['RIDER_ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED'];

function view(order: DemoOrder, relation: RoleCode, meta: DemoMeta): OrderDetailDTO {
  const d = order.detail;
  const a = order.assignment;
  const riderVisible = a && ['ACCEPTED', 'PICKED_UP', 'DELIVERED'].includes(a.status);
  return {
    ...d,
    allowedTransitions: (Object.entries(ORDER_TRANSITIONS[d.status]) as Array<[OrderStatus, RoleCode[]]>)
      .filter(([to, roles]) => !DEDICATED.includes(to) && roles.includes(relation))
      .map(([to]) => to),
    deliveryOtp: relation === 'CUSTOMER' && ['PICKED_UP', 'OUT_FOR_DELIVERY'].includes(d.status) ? order.otp : null,
    rider: riderVisible
      ? { id: meta.rider.id, name: meta.rider.name, phone: meta.rider.phone, vehicleNumber: meta.rider.vehicleNumber, lat: d.source.lat, lng: d.source.lng }
      : null,
  };
}

function summary(order: DemoOrder): OrderSummaryDTO {
  const d = order.detail;
  return {
    id: d.id,
    orderNumber: d.orderNumber,
    status: d.status,
    paymentType: d.paymentType,
    paymentStatus: d.paymentStatus,
    sourceType: d.sourceType,
    sourceName: d.sourceName,
    totalPaise: d.totalPaise,
    itemCount: d.items.length,
    placedAt: d.placedAt,
    etaMinutes: d.etaMinutes,
    customerName: d.customerName?.split(' ')[0],
  };
}

function setStatus(order: DemoOrder, to: OrderStatus, actorRole: string, note?: string) {
  order.detail.status = to;
  order.detail.timeline.push({ status: to, at: now(), note: note ?? null, actorRole });
}

function offerRiderIfPossible(order: DemoOrder) {
  if (order.detail.status === 'PACKED' && state.riderOnline && (!order.assignment || order.assignment.status === 'REJECTED')) {
    order.assignment = { id: uid(), status: 'OFFERED', offeredAt: now() };
  }
}

function findOrder(id: string) {
  return state.orders.find((o) => o.detail.id === id);
}

function couponFor(code: string | null, sourceType: 'SHOP' | 'WAREHOUSE') {
  if (!code) return null;
  const c = COUPONS.find((x) => x.code === code.toUpperCase());
  if (!c) throw new DemoError(400, 'COUPON_INVALID', 'This coupon code is not valid');
  if (c.sourceType && c.sourceType !== sourceType) throw new DemoError(400, 'COUPON_INVALID', 'Valid only on local shop orders');
  return c;
}

function priceCart(cart: DemoCart): CartDTO {
  const items: CartItemDTO[] = [];
  const lines = [];
  let distanceKm: number | null = null;
  let etaMinutes: number | null = null;
  for (const line of cart.items) {
    const hit = offers.get(`${cart.sourceId}|${line.variantId}`);
    if (!hit) continue;
    const { offer, product } = hit;
    distanceKm = offer.distanceKm ?? distanceKm;
    etaMinutes = offer.etaMinutes ?? etaMinutes;
    const problem = offer.availableQty <= 0 ? 'OUT_OF_STOCK' : offer.availableQty < line.quantity ? 'INSUFFICIENT_STOCK' : null;
    items.push({
      id: line.id,
      variantId: line.variantId,
      productId: product.productId,
      productName: product.name,
      productNameKn: product.nameKn,
      imageUrl: product.imageUrl,
      variantLabel: offer.variantLabel,
      quantity: line.quantity,
      unitMrpPaise: offer.mrpPaise,
      unitPricePaise: offer.pricePaise,
      availableQty: offer.availableQty,
      savedForLater: line.savedForLater,
      problem,
    });
    if (!line.savedForLater) {
      lines.push({ variantId: line.variantId, quantity: line.quantity, unitMrpPaise: offer.mrpPaise, unitPricePaise: offer.pricePaise, discountBps: 0, taxBps: 500 });
    }
  }
  let coupon = null;
  let couponError: string | null = null;
  try {
    coupon = couponFor(cart.couponCode, cart.sourceType);
  } catch (e) {
    couponError = (e as Error).message;
  }
  const pricing = lines.length
    ? calculatePricing({ lines, zone: ZONE, distanceKm: distanceKm ?? 1, coupon, commissionBps: cart.sourceType === 'SHOP' ? 1000 : 0 })
    : null;
  const finalPricing = pricing && couponError ? { ...pricing, couponError, couponCode: null } : pricing;
  let blockingReason: string | null = null;
  if (!lines.length) blockingReason = 'Your cart is empty';
  else if (items.some((i) => !i.savedForLater && i.problem)) blockingReason = 'Some items are unavailable – update quantities or remove them';
  else if (pricing && !pricing.meetsMinimumOrder) blockingReason = `Add items worth ₹${(pricing.minOrderShortfallPaise / 100).toFixed(0)} more to place this order`;
  return {
    id: cart.id,
    sourceType: cart.sourceType,
    sourceId: cart.sourceId,
    sourceName: sourceNames.get(cart.sourceId) ?? 'SANTHE',
    items,
    couponCode: cart.couponCode,
    pricing: finalPricing,
    distanceKm,
    etaMinutes,
    serviceable: true,
    blockingReason,
  };
}

function cartsResponse() {
  return { data: state.carts.filter((c) => c.items.length > 0).map(priceCart) };
}

function setCartItem(body: { sourceType: 'SHOP' | 'WAREHOUSE'; sourceId: string; variantId: string; quantity: number }) {
  const hit = offers.get(`${body.sourceId}|${body.variantId}`);
  if (body.quantity > 0 && !hit) throw new DemoError(422, 'NOT_LISTED', 'This item is not sold here');
  if (hit && body.quantity > hit.offer.availableQty) {
    throw new DemoError(422, 'INSUFFICIENT_STOCK', `Only ${hit.offer.availableQty} left in stock`, { availableQty: hit.offer.availableQty });
  }
  let cart = state.carts.find((c) => c.sourceId === body.sourceId);
  if (!cart) {
    if (body.quantity === 0) return;
    cart = { id: uid(), sourceType: body.sourceType, sourceId: body.sourceId, couponCode: null, items: [] };
    state.carts.push(cart);
  }
  const line = cart.items.find((i) => i.variantId === body.variantId);
  if (body.quantity === 0) cart.items = cart.items.filter((i) => i.variantId !== body.variantId);
  else if (line) {
    line.quantity = body.quantity;
    line.savedForLater = false;
  } else cart.items.push({ id: uid(), variantId: body.variantId, quantity: body.quantity, savedForLater: false });
}

function paged<T>(rows: T[], base: unknown) {
  const b = (base ?? {}) as { data?: T[]; meta?: { page: number; pageSize: number; total: number; totalPages: number } };
  const data = [...rows, ...(b.data ?? [])];
  const meta = b.meta ? { ...b.meta, total: b.meta.total + rows.length } : { page: 1, pageSize: 20, total: data.length, totalPages: 1 };
  return { data, meta };
}

function statusFilter(params: Map<string, string>): (s: OrderStatus) => boolean {
  const statuses = params.get('statuses')?.split(',').filter(Boolean) as OrderStatus[] | undefined;
  const status = params.get('status') as OrderStatus | undefined;
  const scope = params.get('scope');
  if (statuses?.length) return (s) => statuses.includes(s);
  if (status) return (s) => s === status;
  if (scope === 'active') return (s) => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(s);
  if (scope === 'completed') return (s) => s === 'DELIVERED';
  if (scope === 'cancelled') return (s) => s === 'CANCELLED' || s === 'REJECTED';
  return () => true;
}

function assignmentDTO(order: DemoOrder, meta: DemoMeta): AssignmentDTO {
  const a = order.assignment!;
  const detail = view(order, 'DELIVERY_PARTNER', meta);
  if (a.status === 'OFFERED') {
    detail.contactPhone = '';
    detail.address = { ...detail.address, line1: detail.address.city, line2: null, contactPhone: '', landmark: null };
  }
  return { id: a.id, status: a.status, offeredAt: a.offeredAt, order: detail, earningPaise: RIDER_EARNING };
}

function assignmentById(id: string) {
  const order = state.orders.find((o) => o.assignment?.id === id);
  if (!order) throw new DemoError(404, 'NOT_FOUND', 'Assignment not found');
  return order;
}

// ───────────── Request handler ─────────────

export interface EngineCtx {
  role: DemoRole | null;
  fixtures: Array<Record<string, unknown>>;
  meta: DemoMeta;
}

type Result = { status: number; body: unknown } | undefined;
const ok = (data: unknown, status = 200): Result => ({ status, body: { data } });

/** Returns a response for requests the simulation owns, or undefined to fall back to recordings. */
export function handle(method: string, path: string, params: Map<string, string>, body: unknown, ctx: EngineCtx): Result {
  const { role, meta } = ctx;
  const b = (body ?? {}) as Record<string, unknown>;
  const recorded = () => lookup(ctx.fixtures, path, params);
  let m: RegExpMatchArray | null;

  // ── cart ──
  if (path === '/cart') {
    if (method === 'GET') return { status: 200, body: cartsResponse() };
  }
  if (path === '/cart/items' && method === 'PUT') {
    setCartItem(b as never);
    save();
    return { status: 200, body: cartsResponse() };
  }
  if ((m = path.match(/^\/cart\/items\/([\w-]+)$/))) {
    const cart = state.carts.find((c) => c.items.some((i) => i.id === m![1]));
    if (!cart) throw new DemoError(404, 'NOT_FOUND', 'Cart item not found');
    if (method === 'DELETE') cart.items = cart.items.filter((i) => i.id !== m![1]);
    if (method === 'PATCH') cart.items.find((i) => i.id === m![1])!.savedForLater = !!b.savedForLater;
    save();
    return { status: 200, body: cartsResponse() };
  }
  if (path === '/cart/coupon' && method === 'POST') {
    const cart = state.carts.find((c) => c.id === b.cartId);
    if (!cart) throw new DemoError(404, 'NOT_FOUND', 'Cart not found');
    const code = (b.code as string | null) ?? null;
    const rule = couponFor(code, cart.sourceType);
    cart.couponCode = code ? code.toUpperCase() : null;
    const dto = priceCart(cart);
    if (rule && dto.pricing?.couponError) {
      cart.couponCode = null;
      throw new DemoError(400, 'COUPON_INVALID', dto.pricing.couponError);
    }
    save();
    return ok(dto);
  }

  // ── checkout ──
  if (path === '/orders/checkout' && method === 'POST') {
    const existing = state.orders.find((o) => o.idempotencyKey === b.idempotencyKey);
    if (existing) return ok(view(existing, 'CUSTOMER', meta));
    const cart = state.carts.find((c) => c.id === b.cartId);
    if (!cart) throw new DemoError(404, 'NOT_FOUND', 'Cart not found');
    const dto = priceCart(cart);
    if (dto.blockingReason || !dto.pricing) throw new DemoError(422, 'CHECKOUT_BLOCKED', dto.blockingReason ?? 'Your cart is empty', { cart: dto });
    if (dto.pricing.totalPaise !== b.expectedTotalPaise) {
      throw new DemoError(409, 'PRICE_CHANGED', 'Prices changed since you opened checkout. Please review the new total.', { cart: dto });
    }
    const addresses = (lookup(ctx.fixtures, '/me/addresses', new Map()) as { data?: AddressDTO[] } | undefined)?.data ?? [];
    const address = addresses.find((a) => a.id === b.addressId) ?? addresses[0];
    if (!address) throw new DemoError(422, 'CHECKOUT_BLOCKED', 'Add a delivery address first');
    const p = dto.pricing;
    const id = uid();
    const placedAt = now();
    const d = new Date();
    const orderNumber = `SN${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}DEMO${Math.floor(Math.random() * 900 + 100)}`;
    const paymentType = (b.paymentType as 'UPI_QR' | 'COD') ?? 'UPI_QR';
    const merchant =
      merchants.get(dto.sourceName) ??
      ({ id: 'demo-qr', provider: 'PHONEPE', merchantName: dto.sourceName, upiId: null, qrImageUrl: `${BASE}demo/uploads/qr/sample-shp-gdg-001.svg`, ownershipStatus: 'APPROVED', isActive: true } as const);
    const detail: OrderDetailDTO = {
      id,
      orderNumber,
      status: 'PLACED',
      paymentType,
      paymentStatus: 'PENDING',
      sourceType: cart.sourceType,
      sourceName: dto.sourceName,
      totalPaise: p.totalPaise,
      itemCount: p.lines.length,
      placedAt,
      etaMinutes: dto.etaMinutes ?? 20,
      customerName: meta.customer.name,
      items: dto.items
        .filter((i) => !i.savedForLater)
        .map((i) => ({
          id: uid(),
          variantId: i.variantId,
          productName: i.productName,
          variantLabel: i.variantLabel,
          quantity: i.quantity,
          unitMrpPaise: i.unitMrpPaise,
          unitPricePaise: i.unitPricePaise,
          lineTotalPaise: i.unitPricePaise * i.quantity,
          isUnavailable: false,
          imageUrl: i.imageUrl,
        })),
      address,
      contactPhone: address.contactPhone,
      deliveryInstructions: (b.deliveryInstructions as string | null) ?? null,
      itemsTotalPaise: p.itemsTotalPaise,
      discountPaise: p.productSavingsPaise,
      couponCode: p.couponCode,
      couponDiscountPaise: p.couponDiscountPaise,
      deliveryFeePaise: p.deliveryFeePaise,
      handlingFeePaise: p.handlingFeePaise,
      taxPaise: p.taxPaise,
      commissionPaise: p.commissionPaise,
      distanceKm: dto.distanceKm ?? 1,
      prepMinutes: null,
      cancelReason: null,
      timeline: [{ status: 'PLACED', at: placedAt, note: null, actorRole: 'CUSTOMER' }],
      payment: {
        id: uid(),
        type: paymentType,
        status: 'PENDING',
        amountPaise: p.totalPaise,
        receivedPaise: 0,
        customerReference: null,
        merchant: paymentType === 'UPI_QR' ? merchant : null,
        upiIntentUrl: null,
        verifications: [],
      },
      rider: null,
      source: { name: dto.sourceName, addressLine: 'Gadag', lat: address.lat + 0.004, lng: address.lng + 0.003, phone: null },
      deliveryOtp: null,
      allowedTransitions: [],
    };
    const order: DemoOrder = {
      detail,
      shopId: cart.sourceType === 'SHOP' ? cart.sourceId : null,
      warehouseId: cart.sourceType === 'WAREHOUSE' ? cart.sourceId : null,
      otp: String(Math.floor(1000 + Math.random() * 9000)),
      idempotencyKey: String(b.idempotencyKey),
      assignment: null,
    };
    state.orders.unshift(order);
    cart.items = cart.items.filter((i) => i.savedForLater);
    cart.couponCode = null;
    save();
    return ok(view(order, 'CUSTOMER', meta), 201);
  }

  // ── order lists (demo orders merged in front of recorded history) ──
  if (path === '/orders' && method === 'GET' && role === 'customer') {
    const f = statusFilter(params);
    return { status: 200, body: paged(state.orders.filter((o) => f(o.detail.status)).map(summary), recorded()) };
  }
  if ((m = path.match(/^\/retailer\/shops\/([\w-]+)\/orders(\/counts)?$/)) && method === 'GET') {
    const mine = state.orders.filter((o) => o.shopId === m![1]);
    return mergeList(mine, !!m[2], params, recorded());
  }
  if ((m = path.match(/^\/warehouses\/([\w-]+)\/orders(\/counts)?$/)) && method === 'GET') {
    const mine = state.orders.filter((o) => o.warehouseId === m![1]);
    return mergeList(mine, !!m[2], params, recorded());
  }
  if ((m = path.match(/^\/retailer\/shops\/([\w-]+)\/payments$/)) && method === 'GET') {
    const rows = state.orders
      .filter((o) => o.shopId === m![1] && o.detail.paymentType === 'UPI_QR' && ['PENDING', 'AWAITING_VERIFICATION'].includes(o.detail.paymentStatus))
      .map((o) => ({
        orderId: o.detail.id,
        orderNumber: o.detail.orderNumber,
        status: o.detail.status,
        paymentStatus: o.detail.paymentStatus,
        paymentType: o.detail.paymentType,
        totalPaise: o.detail.totalPaise,
        amountPaise: o.detail.totalPaise,
        receivedPaise: 0,
        customerReference: o.detail.payment?.customerReference ?? null,
        customerName: meta.customer.name.split(' ')[0],
        placedAt: o.detail.placedAt,
        updatedAt: null,
      }));
    return { status: 200, body: paged(rows, recorded()) };
  }
  if ((m = path.match(/^\/warehouses\/([\w-]+)\/pick-queue$/)) && method === 'GET') {
    const rows = state.orders
      .filter((o) => o.warehouseId === m![1] && ['PLACED', 'ACCEPTED', 'PREPARING'].includes(o.detail.status))
      .map((o) => ({
        ...summary(o),
        acceptedAt: o.detail.timeline.find((t) => t.status === 'ACCEPTED')?.at ?? null,
        unitCount: o.detail.items.reduce((s, i) => s + i.quantity, 0),
        items: o.detail.items.map(pickLine),
      }));
    const base = (recorded() as { data?: unknown[] } | undefined)?.data ?? [];
    return ok([...rows, ...base]);
  }
  if ((m = path.match(/^\/warehouses\/([\w-]+)\/dispatch$/)) && method === 'GET') {
    const rows = state.orders
      .filter((o) => o.warehouseId === m![1] && ['PACKED', 'RIDER_ASSIGNED'].includes(o.detail.status))
      .map((o) => ({
        ...summary(o),
        packedAt: o.detail.timeline.find((t) => t.status === 'PACKED')?.at ?? null,
        waitingMinutes: 0,
        distanceKm: o.detail.distanceKm,
        assignment: o.assignment
          ? { id: o.assignment.id, status: o.assignment.status, offeredAt: o.assignment.offeredAt, riderName: meta.rider.name, riderPhone: meta.rider.phone, vehicleNumber: meta.rider.vehicleNumber, vehicleType: 'SCOOTER' }
          : null,
      }));
    const base = (recorded() as { data?: unknown[] } | undefined)?.data ?? [];
    return ok([...rows, ...base]);
  }
  if (path === '/admin/orders' && method === 'GET') {
    const f = statusFilter(params);
    return { status: 200, body: paged(state.orders.filter((o) => f(o.detail.status)).map(summary), recorded()) };
  }

  // ── one order ──
  if ((m = path.match(/^\/orders\/([\w-]+)(\/.*)?$/))) {
    const order = findOrder(m[1]!);
    if (!order) return undefined; // a recorded (historical) order
    const sub = m[2] ?? '';
    const relation = role ? relationFor(role, order, meta) : null;
    if (!relation) throw new DemoError(404, 'NOT_FOUND', 'Order not found');

    if (sub === '' && method === 'GET') return ok(view(order, relation, meta));
    if (sub === '/payment' && method === 'GET') return ok(order.detail.payment);
    if (sub === '/invoice') return { status: 200, body: '<p>The printable invoice is available in the full app.</p>' };
    if (sub === '/payment/reference' && method === 'POST') {
      if (relation !== 'CUSTOMER') throw new DemoError(403, 'FORBIDDEN', 'Only the customer can do this');
      order.detail.paymentStatus = 'AWAITING_VERIFICATION';
      order.detail.payment = { ...order.detail.payment!, status: 'AWAITING_VERIFICATION', customerReference: (b.transactionRef as string) ?? null };
      save();
      return ok(order.detail.payment);
    }
    if (sub === '/payment/verify' && method === 'POST') {
      if (!['DELIVERY_PARTNER', 'RETAILER', 'WAREHOUSE_MANAGER', 'SUPER_ADMIN'].includes(relation)) {
        throw new DemoError(403, 'FORBIDDEN', 'Only the assigned delivery partner or the merchant can confirm this payment');
      }
      if (!b.merchantSideConfirmed) throw new DemoError(400, 'VALIDATION_ERROR', 'Confirm that you checked the merchant account');
      const pay = order.detail.payment!;
      if (pay.verifications.some((v) => v.id === b.idempotencyKey)) return ok(pay);
      if (pay.status === 'VERIFIED') throw new DemoError(409, 'ALREADY_VERIFIED', 'Payment is already verified');
      const received = pay.receivedPaise + Number(b.amountReceivedPaise ?? 0);
      const status = received >= pay.amountPaise ? 'VERIFIED' : 'PARTIALLY_PAID';
      const actorName = relation === 'DELIVERY_PARTNER' ? meta.rider.name : relation === 'RETAILER' ? 'Basavaraj Shettar' : relation === 'WAREHOUSE_MANAGER' ? 'Suresh Patil' : 'Meera Patil';
      order.detail.paymentStatus = status;
      order.detail.payment = {
        ...pay,
        status,
        receivedPaise: received,
        verifications: [
          ...pay.verifications,
          { id: String(b.idempotencyKey ?? uid()), action: 'CONFIRM', actorName, actorRole: relation, amountPaise: Number(b.amountReceivedPaise ?? 0), transactionRef: (b.transactionRef as string) ?? null, reason: null, createdAt: now() },
        ],
      };
      save();
      return ok(order.detail.payment, 201);
    }
    if ((sub === '/transition' || sub === '/cancel') && method === 'POST') {
      const to = (sub === '/cancel' ? 'CANCELLED' : b.to) as OrderStatus;
      if (DEDICATED.includes(to)) throw new DemoError(403, 'FORBIDDEN', 'Use the delivery flow for this step');
      if (!canTransitionOrder(order.detail.status, to, relation)) {
        throw new DemoError(409, 'INVALID_TRANSITION', `Order is ${order.detail.status.toLowerCase().replace(/_/g, ' ')} and cannot move to ${to.toLowerCase().replace(/_/g, ' ')}`);
      }
      if (to === 'ACCEPTED' && b.prepMinutes) order.detail.prepMinutes = Number(b.prepMinutes);
      if (to === 'CANCELLED' || to === 'REJECTED') {
        order.detail.cancelReason = (b.reason as string) ?? (b.note as string) ?? null;
        if (order.detail.paymentStatus !== 'VERIFIED') order.detail.paymentStatus = 'FAILED';
        order.assignment = null;
      }
      setStatus(order, to, relation, (b.reason as string) ?? (b.note as string));
      offerRiderIfPossible(order);
      save();
      return ok(view(order, relation, meta));
    }
    if (sub === '/items' && method === 'POST') {
      for (const it of (b.items as Array<{ orderItemId: string; isUnavailable: boolean }>) ?? []) {
        const line = order.detail.items.find((i) => i.id === it.orderItemId);
        if (line) line.isUnavailable = it.isUnavailable;
      }
      save();
      return ok(view(order, relation, meta));
    }
    if (sub === '/request-rider' && method === 'POST') {
      offerRiderIfPossible(order);
      save();
      return ok({ offered: !!order.assignment && order.assignment.status === 'OFFERED' });
    }
    if (sub === '/reorder' && method === 'POST') {
      for (const it of order.detail.items) {
        try {
          setCartItem({ sourceType: order.detail.sourceType, sourceId: (order.shopId ?? order.warehouseId)!, variantId: it.variantId, quantity: it.quantity });
        } catch {
          /* skip unavailable */
        }
      }
      save();
      return ok({ skipped: [] });
    }
    return undefined;
  }

  // ── delivery partner ──
  if (path === '/delivery/me' && method === 'GET') {
    const rec = recorded() as { data?: Record<string, unknown> } | undefined;
    return rec?.data ? ok({ ...rec.data, isOnline: state.riderOnline }) : undefined;
  }
  if (path === '/delivery/availability' && method === 'PATCH') {
    const online = !!b.isOnline;
    if (!online && state.orders.some((o) => o.assignment && ['ACCEPTED', 'PICKED_UP'].includes(o.assignment.status))) {
      throw new DemoError(409, 'ACTIVE_DELIVERY', 'Finish your active delivery before going offline');
    }
    state.riderOnline = online;
    if (online) state.orders.forEach(offerRiderIfPossible);
    else state.orders.forEach((o) => o.assignment?.status === 'OFFERED' && (o.assignment = null));
    save();
    return ok({ isOnline: online });
  }
  if (path === '/delivery/location' && method === 'POST') return ok({ ok: true });
  if (path === '/delivery/assignments' && method === 'GET') {
    const active = params.get('scope') !== 'history';
    const mine = state.orders.filter((o) => o.assignment && (active ? ['OFFERED', 'ACCEPTED', 'PICKED_UP'] : ['DELIVERED']).includes(o.assignment.status));
    const base = active ? [] : ((recorded() as { data?: AssignmentDTO[] } | undefined)?.data ?? []);
    return ok([...mine.map((o) => assignmentDTO(o, meta)), ...base]);
  }
  if ((m = path.match(/^\/delivery\/assignments\/([\w-]+)(\/\w+)?$/))) {
    const order = state.orders.find((o) => o.assignment?.id === m![1]);
    if (!order) return undefined;
    const a = order.assignment!;
    const step = m[2] ?? '';
    if (step === '' && method === 'GET') return ok(assignmentDTO(order, meta));
    if (step === '/respond') {
      if (a.status !== 'OFFERED') throw new DemoError(409, 'OFFER_CLOSED', 'This offer is no longer open');
      if (!b.accept) {
        a.status = 'REJECTED';
        save();
        return ok(null);
      }
      a.status = 'ACCEPTED';
      setStatus(order, 'RIDER_ASSIGNED', 'DELIVERY_PARTNER');
    } else if (step === '/pickup') {
      if (a.status !== 'ACCEPTED') throw new DemoError(409, 'INVALID_STEP', 'This step is not available now');
      a.status = 'PICKED_UP';
      setStatus(order, 'PICKED_UP', 'DELIVERY_PARTNER');
    } else if (step === '/start') {
      if (order.detail.status !== 'PICKED_UP') throw new DemoError(409, 'INVALID_STEP', 'This step is not available now');
      setStatus(order, 'OUT_FOR_DELIVERY', 'DELIVERY_PARTNER');
    } else if (step === '/complete') {
      if (order.detail.status !== 'OUT_FOR_DELIVERY') throw new DemoError(409, 'INVALID_STEP', 'Start the trip before completing delivery');
      if (String(b.otp) !== order.otp) throw new DemoError(422, 'OTP_INVALID', 'Incorrect OTP. Ask the customer for the 4-digit code shown in their app.');
      if (order.detail.paymentStatus !== 'VERIFIED') {
        throw new DemoError(409, 'PAYMENT_NOT_VERIFIED', order.detail.paymentType === 'COD' ? 'Record the cash collected before completing delivery' : 'Payment has not been verified yet');
      }
      a.status = 'DELIVERED';
      setStatus(order, 'DELIVERED', 'DELIVERY_PARTNER');
    } else return undefined;
    save();
    return ok(assignmentDTO(order, meta));
  }
  if (path === '/delivery/earnings' && method === 'GET') {
    const rec = (recorded() as { data?: Record<string, number> } | undefined)?.data;
    if (!rec) return undefined;
    const extra = state.orders.filter((o) => o.assignment?.status === 'DELIVERED').length;
    return ok({
      ...rec,
      todayPaise: (rec.todayPaise ?? 0) + extra * RIDER_EARNING,
      todayDeliveries: (rec.todayDeliveries ?? 0) + extra,
      weekPaise: (rec.weekPaise ?? 0) + extra * RIDER_EARNING,
      totalPaise: (rec.totalPaise ?? 0) + extra * RIDER_EARNING,
      isOnline: state.riderOnline,
    });
  }

  return undefined;
}

function mergeList(mine: DemoOrder[], counts: boolean, params: Map<string, string>, base: unknown): Result {
  if (counts) {
    const c = { ...(((base as { data?: Record<string, number> } | undefined)?.data ?? {}) as Record<string, number>) };
    for (const o of mine) c[o.detail.status] = (c[o.detail.status] ?? 0) + 1;
    return ok(c);
  }
  const f = statusFilter(params);
  return { status: 200, body: paged(mine.filter((o) => f(o.detail.status)).map(summary), base) };
}

export { assignmentById };
