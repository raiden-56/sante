import { PrismaClient } from '@prisma/client';
import { seedCore } from './seed/core.js';
import { seedOps } from './seed/ops.js';
import { seedAdmin } from './seed/admin.js';

/**
 * Development seed for Gadag district. Idempotent: safe to run repeatedly (upserts by natural keys).
 *   core.ts  – roles/permissions, users for every role, locations/zones/PIN codes, categories, brands,
 *              products & variants, warehouses, shops, inventory, merchant QRs, coupons, promotions, settings
 *   ops.ts   – suppliers, purchase orders, batches/expiry, stock ledger samples
 *   admin.ts – sample orders across all states, support tickets, notifications
 */
const prisma = new PrismaClient();

async function main() {
  console.log('Seeding SANTHE (Gadag)…');
  await seedCore(prisma);
  await seedOps(prisma);
  await seedAdmin(prisma);
  console.log('Seed complete. Demo accounts are listed in README.md');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
