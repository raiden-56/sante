import { PERMISSIONS } from '@santhe/shared';
import { prisma } from '../lib/prisma.js';
import type { AuthContext } from '../middleware/auth.js';

/**
 * The account background jobs act as (e.g. auto-rejecting orders a store ignored), so every
 * status change still has an actor in OrderStatusHistory and the audit log.
 * It has no password, phone, passkey or Google link, so nobody can sign in as it, and no tokens are issued:
 * the AuthContext is built directly in-process.
 */
export const SYSTEM_EMAIL = 'system@santhe.internal';
export const SYSTEM_NAME = 'SANTHE System';

let cached: AuthContext | null = null;

export async function systemContext(): Promise<AuthContext> {
  if (cached) return cached;
  const role = await prisma.role.upsert({
    where: { code: 'SUPER_ADMIN' },
    update: {},
    create: { code: 'SUPER_ADMIN', name: 'Super admin' },
  });
  const user = await prisma.user.upsert({
    where: { email: SYSTEM_EMAIL },
    update: { status: 'ACTIVE', passwordHash: null, phone: null, googleSub: null, deletedAt: null },
    create: { email: SYSTEM_EMAIL, fullName: SYSTEM_NAME, status: 'ACTIVE', emailVerified: false },
  });
  await prisma.userRole.upsert({
    where: { userId_roleId: { userId: user.id, roleId: role.id } },
    update: {},
    create: { userId: user.id, roleId: role.id, grantedBy: 'system' },
  });
  cached = {
    userId: user.id,
    sessionId: 'system',
    fullName: SYSTEM_NAME,
    roles: ['SUPER_ADMIN'],
    permissions: new Set<string>(Object.values(PERMISSIONS)),
    shopIds: [],
    warehouseIds: [],
    isRider: false,
  };
  return cached;
}

/** For tests. */
export function resetSystemContext() {
  cached = null;
}
