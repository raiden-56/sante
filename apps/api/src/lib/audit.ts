import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import type { Db } from './prisma.js';
import { prisma } from './prisma.js';
import { clientIp } from './http.js';

export interface AuditEntry {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  req?: Request;
}

/** Append-only. Pass the transaction client so the audit row commits atomically with the change. */
export async function audit(entry: AuditEntry, db: Db = prisma) {
  await db.auditLog.create({
    data: {
      actorId: entry.actorId ?? entry.req?.auth?.userId ?? null,
      actorRole: entry.actorRole ?? entry.req?.auth?.roles.join(',') ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      before: (entry.before ?? undefined) as Prisma.InputJsonValue | undefined,
      after: (entry.after ?? undefined) as Prisma.InputJsonValue | undefined,
      ipAddress: entry.req ? clientIp(entry.req) : null,
      userAgent: entry.req?.headers['user-agent']?.slice(0, 300) ?? null,
    },
  });
}
