import crypto from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { DEFAULT_ROLE_PERMISSIONS, ROLES, type RoleCode } from '@santhe/shared';
import { prisma } from '../src/lib/prisma.js';
import { signAccessToken } from '../src/middleware/auth.js';
import { deliveryOtpFor } from '../src/lib/otp.js';
import { invalidateSetting } from '../src/lib/settings.js';

export const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);

let appPromise: Promise<Express> | null = null;
export function getApp(): Promise<Express> {
  appPromise ??= import('../src/app.js').then((m) => m.createApp());
  return appPromise;
}

const GADAG = { lat: 15.431, lng: 75.635 };

/** Deletes all rows (child tables first) so each test file starts clean. */
export async function resetDb() {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) {
    await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"public"."${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  }
  invalidateSetting();
}

async function seedRoles() {
  for (const code of ROLES) {
    const role = await prisma.role.upsert({ where: { code }, update: {}, create: { code, name: code } });
    for (const perm of DEFAULT_ROLE_PERMISSIONS[code]) {
      const p = await prisma.permission.upsert({ where: { code: perm }, update: {}, create: { code: perm } });
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: p.id } },
        update: {},
        create: { roleId: role.id, permissionId: p.id },
      });
    }
  }
}

let phoneSeq = 0;
export async function createUser(name: string, roles: RoleCode[]) {
  phoneSeq++;
  const user = await prisma.user.create({
    data: {
      fullName: name,
      phone: `+9198${String(Date.now()).slice(-5)}${String(phoneSeq).padStart(3, '0')}`,
      roles: { create: await Promise.all(roles.map(async (code) => ({ roleId: (await prisma.role.findUniqueOrThrow({ where: { code } })).id }))) },
    },
  });
  const session = await prisma.session.create({
    data: {
      userId: user.id,
      familyId: crypto.randomUUID(),
      refreshTokenHash: crypto.randomBytes(16).toString('hex'),
      expiresAt: new Date(Date.now() + 86_400_000),
    },
  });
  return { user, token: signAccessToken(user.id, session.id) };
}

export async function createAddress(userId: string, point = { lat: GADAG.lat + 0.002, lng: GADAG.lng + 0.001 }) {
  return prisma.customerAddress.create({
    data: {
      userId,
      label: 'Home',
      contactName: 'Test Customer',
      contactPhone: '+919845000000',
      line1: 'Station Road',
      pincode: '582101',
      city: 'Gadag',
      lat: point.lat,
      lng: point.lng,
      isDefault: true,
    },
  });
}

/** A complete minimal marketplace: zone, two shops with owners, one warehouse, product, riders, customers. */
export async function buildWorld(opts: { stock?: number } = {}) {
  await seedRoles();
  const location = await prisma.location.create({ data: { name: 'Gadag-Betageri', centerLat: GADAG.lat, centerLng: GADAG.lng } });
  const zone = await prisma.serviceZone.create({
    data: {
      locationId: location.id,
      name: 'Gadag Central',
      centerLat: GADAG.lat,
      centerLng: GADAG.lng,
      radiusKm: 6,
      minOrderPaise: 0,
      freeDeliveryAbovePaise: 19900,
      baseDeliveryFeePaise: 2500,
      perKmFeePaise: 500,
      handlingFeePaise: 500,
    },
  });
  const category = await prisma.category.create({ data: { slug: 'staples', name: 'Staples', commissionBps: 1000, taxBps: 500 } });
  const product = await prisma.product.create({
    data: {
      slug: `sona-masoori-${crypto.randomUUID().slice(0, 6)}`,
      name: 'Sona Masoori Rice',
      nameKn: 'ಸೋನಾ ಮಸೂರಿ ಅಕ್ಕಿ',
      categoryId: category.id,
      variants: { create: { sku: `RICE-${crypto.randomUUID().slice(0, 6)}`, label: '1 kg', unit: 'KILOGRAM', unitValue: 1, mrpPaise: 7000, basePricePaise: 6500 } },
    },
    include: { variants: true },
  });
  const variant = product.variants[0]!;

  const retailerA = await createUser('Basavaraj', ['CUSTOMER', 'RETAILER']);
  const retailerB = await createUser('Prakash', ['CUSTOMER', 'RETAILER']);
  const mkShop = async (owner: { id: string }, code: string, lat: number, lng: number) => {
    await prisma.retailerProfile.create({ data: { userId: owner.id } });
    return prisma.shop.create({
      data: {
        code,
        ownerId: owner.id,
        name: `Shop ${code}`,
        category: 'GROCERY',
        phone: '+919845000001',
        addressLine: 'Market Road, Gadag',
        pincode: '582101',
        lat,
        lng,
        zoneId: zone.id,
        status: 'APPROVED',
        isOpen: true,
        openingTime: '00:00',
        closingTime: '23:59',
        serviceRadiusKm: 5,
      },
    });
  };
  const shopA = await mkShop(retailerA.user, 'SHOP-A', GADAG.lat + 0.003, GADAG.lng + 0.002);
  const shopB = await mkShop(retailerB.user, 'SHOP-B', GADAG.lat - 0.003, GADAG.lng - 0.002);
  for (const shop of [shopA, shopB]) {
    await prisma.shopInventory.create({ data: { shopId: shop.id, variantId: variant.id, pricePaise: 6000, availableQty: opts.stock ?? 10 } });
    await prisma.paymentMethod.create({
      data: { ownerType: 'SHOP', shopId: shop.id, provider: 'PHONEPE', merchantName: shop.name, qrImageUrl: 'http://localhost/qr.svg', ownershipStatus: 'APPROVED' },
    });
  }

  const riders = [];
  for (const [i, name] of ['Manjunath', 'Imran'].entries()) {
    const r = await createUser(name, ['CUSTOMER', 'DELIVERY_PARTNER']);
    await prisma.deliveryPartner.create({
      data: {
        userId: r.user.id,
        status: 'APPROVED',
        vehicleType: 'SCOOTER',
        vehicleNumber: `KA26AB10${i}`,
        licenceNumber: `KA2620200000${i}`,
        documents: [],
        isOnline: true,
        currentLat: GADAG.lat + 0.001 * (i + 1),
        currentLng: GADAG.lng,
      },
    });
    riders.push(r);
  }

  const customer1 = await createUser('Asha', ['CUSTOMER']);
  const customer2 = await createUser('Ravi', ['CUSTOMER']);
  const admin = await createUser('Meera', ['CUSTOMER', 'SUPER_ADMIN']);
  const address1 = await createAddress(customer1.user.id);
  const address2 = await createAddress(customer2.user.id);
  const outsideAddress = await createAddress(customer1.user.id, { lat: 16.2, lng: 76.4 });
  await prisma.customerAddress.update({ where: { id: address1.id }, data: { isDefault: true } });

  return { zone, variant, product, shopA, shopB, retailerA, retailerB, riders, customer1, customer2, admin, address1, address2, outsideAddress };
}

export type World = Awaited<ReturnType<typeof buildWorld>>;

export const authed = async (token: string) => {
  const app = await getApp();
  const wrap = (m: 'get' | 'post' | 'put' | 'patch' | 'delete') => (url: string) => request(app)[m](url).set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post'), put: wrap('put'), patch: wrap('patch'), delete: wrap('delete') };
};

/** Adds an item to a shop cart and returns the priced cart for the address. */
export async function fillCart(token: string, shopId: string, variantId: string, quantity: number, addressId: string) {
  const c = await authed(token);
  const put = await c.put(`/api/v1/cart/items?addressId=${addressId}`).send({ sourceType: 'SHOP', sourceId: shopId, variantId, quantity });
  if (put.status !== 200) throw new Error(`cart failed: ${put.status} ${JSON.stringify(put.body)}`);
  const cart = put.body.data.find((x: { sourceId: string }) => x.sourceId === shopId);
  return cart as { id: string; pricing: { totalPaise: number } | null; blockingReason: string | null };
}

export async function checkout(token: string, cart: { id: string; pricing: { totalPaise: number } | null }, addressId: string, extra: Record<string, unknown> = {}) {
  const c = await authed(token);
  return c.post('/api/v1/orders/checkout').send({
    cartId: cart.id,
    addressId,
    paymentType: 'UPI_QR',
    idempotencyKey: crypto.randomUUID(),
    expectedTotalPaise: cart.pricing?.totalPaise ?? 0,
    ...extra,
  });
}

/** Moves a placed order through the store steps to PACKED (store owner token). */
export async function packOrder(storeToken: string, orderId: string) {
  const c = await authed(storeToken);
  for (const to of ['ACCEPTED', 'PREPARING', 'PACKED']) {
    const r = await c.post(`/api/v1/orders/${orderId}/transition`).send({ to, prepMinutes: to === 'ACCEPTED' ? 10 : undefined });
    if (r.status !== 200) throw new Error(`transition ${to} failed: ${r.status} ${JSON.stringify(r.body)}`);
  }
}

/** Waits for the async auto-offer that follows PACKED. */
export async function waitForOffer(orderId: string, tries = 40) {
  for (let i = 0; i < tries; i++) {
    const a = await prisma.deliveryAssignment.findFirst({ where: { orderId, status: 'OFFERED' } });
    if (a) return a;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('no rider offer was created');
}

export const otpFor = deliveryOtpFor;
export const uuid = () => crypto.randomUUID();
