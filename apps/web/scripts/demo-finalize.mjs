/**
 * Post-processes recordings in public/demo/data:
 *  - fills product photos from apps/api/prisma/seed/product-images.json into responses recorded before
 *    photos existed (cards, details, order and cart lines)
 *  - writes meta.json (ids of the demo customer, shop, warehouse and rider) used by the demo engine
 *
 *   node scripts/demo-finalize.mjs
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.cwd(), 'public/demo/data');
const images = JSON.parse(readFileSync(path.resolve(process.cwd(), '../api/prisma/seed/product-images.json'), 'utf8'));
const bySlug = new Map(images.filter((e) => e.imageUrl).map((e) => [e.slug, e.imageUrl]));
const byName = new Map();

const read = (f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8'));
const files = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'meta.json');

// first pass: learn product name → slug from any card/detail
for (const f of files) {
  const walk = (v) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach(walk);
    if (typeof v.slug === 'string' && typeof v.name === 'string' && bySlug.has(v.slug)) byName.set(v.name, bySlug.get(v.slug));
    Object.values(v).forEach(walk);
  };
  walk(read(f));
}

let filled = 0;
for (const f of files) {
  const data = read(f);
  const walk = (v) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach(walk);
    const url = (typeof v.slug === 'string' && bySlug.get(v.slug)) || (typeof v.productName === 'string' && byName.get(v.productName)) || null;
    if (url) {
      if ('imageUrl' in v && v.imageUrl !== url) {
        v.imageUrl = url;
        filled++;
      }
      if (Array.isArray(v.images) && typeof v.slug === 'string') v.images = [url];
    }
    Object.values(v).forEach(walk);
  };
  walk(data);
  writeFileSync(path.join(dir, f), JSON.stringify(data));
}

const me = (f) => read(f)['/auth/me']?.data;
const customer = me('customer.json');
const retailer = me('retailer.json');
const warehouse = me('warehouse.json');
const rider = me('delivery.json');
const riderProfile = read('delivery.json')['/delivery/me']?.data;
const meta = {
  customer: { id: customer.id, name: customer.fullName, phone: customer.phone },
  shopId: retailer?.shopIds?.[0] ?? null,
  warehouseId: warehouse?.warehouseIds?.[0] ?? null,
  rider: { id: rider.id, name: rider.fullName, phone: rider.phone, vehicleNumber: riderProfile?.vehicleNumber ?? 'KA26' },
};
writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
console.log(`[demo] filled ${filled} image fields; meta for`, meta.customer.name, '/', meta.rider.name);
for (const f of files) console.log(`  ${f}: ${(readFileSync(path.join(dir, f)).length / 1024).toFixed(0)} KB`);
