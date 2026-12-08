/**
 * Applies prisma/seed/product-images.json to the products already in the database
 * (the seed also reads this file, so new databases get the same images).
 *
 *   pnpm --filter @santhe/api images:apply
 *
 * Only `Product.images` changes; nothing else is touched.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

interface Entry {
  slug: string;
  imageUrl: string | null;
}

const file = path.resolve(process.cwd(), 'prisma/seed/product-images.json');
const entries = JSON.parse(readFileSync(file, 'utf8')) as Entry[];
const prisma = new PrismaClient();

let updated = 0;
let missing = 0;
for (const e of entries) {
  if (!e.imageUrl) continue;
  const res = await prisma.product.updateMany({ where: { slug: e.slug }, data: { images: [e.imageUrl] } });
  if (res.count) updated += res.count;
  else missing++;
}
console.log(`Product images applied: ${updated} updated${missing ? `, ${missing} slugs not found` : ''}.`);
await prisma.$disconnect();
