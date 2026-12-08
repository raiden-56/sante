import { Router } from 'express';
import { z } from 'zod';
import type { CustomerAddress } from '@prisma/client';
import { PERMISSIONS, addressSchema, type AddressDTO, type AddressInput } from '@santhe/shared';
import { auth, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok } from '../../lib/http.js';
import { prisma, tx, type Tx } from '../../lib/prisma.js';
import { notFound, unprocessable } from '../../lib/errors.js';
import { findZoneForPoint } from '../locations/zone.service.js';

/**
 * Customer address book. Mounted by meRouter at /me/addresses (requests arrive authenticated).
 * Ownership: every lookup is scoped to the signed-in user; other users' ids answer 404.
 * Responses add `serviceable` (inside an active delivery zone right now).
 */
export const addressRouter = Router({ mergeParams: true });
addressRouter.use(requirePermission(PERMISSIONS.ADDRESS_MANAGE_OWN));

const MAX_ADDRESSES = 20;
const idParam = z.object({ id: z.string().uuid() });

export type AddressWithServiceability = AddressDTO & { serviceable: boolean };

function toDTO(a: CustomerAddress): AddressDTO {
  return {
    id: a.id,
    label: a.label,
    contactName: a.contactName,
    contactPhone: a.contactPhone,
    line1: a.line1,
    line2: a.line2,
    landmark: a.landmark,
    pincode: a.pincode,
    city: a.city,
    lat: a.lat,
    lng: a.lng,
    isDefault: a.isDefault,
  };
}

async function withServiceability(a: CustomerAddress): Promise<AddressWithServiceability> {
  return { ...toDTO(a), serviceable: !!(await findZoneForPoint({ lat: a.lat, lng: a.lng })) };
}

async function owned(userId: string, id: string, db: Tx | typeof prisma = prisma) {
  const a = await db.customerAddress.findFirst({ where: { id, userId, deletedAt: null } });
  if (!a) throw notFound('Address');
  return a;
}

/** Keeps CustomerProfile.defaultAddressId in step with the isDefault flag. */
async function makeDefault(db: Tx, userId: string, id: string) {
  await db.customerAddress.updateMany({ where: { userId, isDefault: true, NOT: { id } }, data: { isDefault: false } });
  await db.customerAddress.update({ where: { id }, data: { isDefault: true } });
  await db.customerProfile.upsert({ where: { userId }, create: { userId, defaultAddressId: id }, update: { defaultAddressId: id } });
}

function fields(input: AddressInput) {
  return {
    label: input.label,
    contactName: input.contactName,
    contactPhone: input.contactPhone,
    line1: input.line1,
    line2: input.line2 ?? null,
    landmark: input.landmark ?? null,
    pincode: input.pincode,
    city: input.city,
    lat: input.lat,
    lng: input.lng,
  };
}

addressRouter.get('/', async (req, res) => {
  const { userId } = auth(req);
  const rows = await prisma.customerAddress.findMany({
    where: { userId, deletedAt: null },
    orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
  });
  ok(res, await Promise.all(rows.map(withServiceability)));
});

addressRouter.post('/', validate({ body: addressSchema }), async (req, res) => {
  const { userId } = auth(req);
  const input = req.body as AddressInput;
  const created = await tx(async (db) => {
    const count = await db.customerAddress.count({ where: { userId, deletedAt: null } });
    if (count >= MAX_ADDRESSES) throw unprocessable(`You can save up to ${MAX_ADDRESSES} addresses`, 'ADDRESS_LIMIT');
    const a = await db.customerAddress.create({ data: { userId, ...fields(input), isDefault: false } });
    // The first address always becomes the default.
    if (count === 0 || input.isDefault) await makeDefault(db, userId, a.id);
    return db.customerAddress.findUniqueOrThrow({ where: { id: a.id } });
  });
  ok(res, await withServiceability(created), 201);
});

addressRouter.put('/:id', validate({ params: idParam, body: addressSchema }), async (req, res) => {
  const { userId } = auth(req);
  const input = req.body as AddressInput;
  const updated = await tx(async (db) => {
    await owned(userId, req.params.id as string, db);
    await db.customerAddress.update({ where: { id: req.params.id as string }, data: fields(input) });
    if (input.isDefault) await makeDefault(db, userId, req.params.id as string);
    return db.customerAddress.findUniqueOrThrow({ where: { id: req.params.id as string } });
  });
  ok(res, await withServiceability(updated));
});

addressRouter.delete('/:id', validate({ params: idParam }), async (req, res) => {
  const { userId } = auth(req);
  await tx(async (db) => {
    const a = await owned(userId, req.params.id as string, db);
    await db.customerAddress.update({ where: { id: a.id }, data: { deletedAt: new Date(), isDefault: false } });
    if (a.isDefault) {
      const next = await db.customerAddress.findFirst({ where: { userId, deletedAt: null }, orderBy: { updatedAt: 'desc' } });
      if (next) await makeDefault(db, userId, next.id);
      else await db.customerProfile.updateMany({ where: { userId }, data: { defaultAddressId: null } });
    }
  });
  ok(res, { id: req.params.id, deleted: true });
});

addressRouter.post('/:id/default', validate({ params: idParam }), async (req, res) => {
  const { userId } = auth(req);
  const a = await tx(async (db) => {
    await owned(userId, req.params.id as string, db);
    await makeDefault(db, userId, req.params.id as string);
    return db.customerAddress.findUniqueOrThrow({ where: { id: req.params.id as string } });
  });
  ok(res, await withServiceability(a));
});
