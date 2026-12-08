import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { PERMISSIONS, ROLES, broadcastSchema, paginationQuery, settingUpdateSchema } from '@santhe/shared';
import { auth, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { iso, ok, pageArgs, paged, query } from '../../lib/http.js';
import { prisma, tx } from '../../lib/prisma.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { logger } from '../../lib/logger.js';
import { SETTING_DEFAULTS, invalidateSetting } from '../../lib/settings.js';
import { notify } from '../notifications/notify.js';
import { SYSTEM_EMAIL } from '../../jobs/systemUser.js';
import { optionalRange, param, rangeQuery } from './admin.common.js';
import { chunk, num } from './admin.utils.js';
import { SETTING_DESCRIPTIONS, SETTING_SCHEMAS, isSettingKey } from './settings.schemas.js';

/** Notifications (broadcast), settings and the audit log. */
export const platformRouter = Router();

// ── Broadcast notifications ──

const BATCH = 200;

platformRouter.post('/notifications/broadcast', requirePermission(PERMISSIONS.NOTIFICATION_BROADCAST), validate({ body: broadcastSchema }), async (req, res) => {
  const ctx = auth(req);
  const { roles, title, body } = req.body as z.infer<typeof broadcastSchema>;
  const unknown = roles.filter((r) => !(ROLES as readonly string[]).includes(r));
  if (unknown.length) throw badRequest(`Unknown role: ${unknown.join(', ')}`, { unknown }, 'UNKNOWN_ROLE');
  // `email: { not: X }` does not match NULL in SQL, so phone-only users are included explicitly.
  const users = await prisma.user.findMany({
    where: {
      status: 'ACTIVE',
      deletedAt: null,
      OR: [{ email: null }, { email: { not: SYSTEM_EMAIL } }],
      roles: { some: { role: { code: { in: roles } } } },
    },
    select: { id: true },
  });
  const ids = users.map((u) => u.id);
  const broadcastId = crypto.randomUUID();
  await audit({ req, action: 'NOTIFICATION_BROADCAST', entityType: 'Broadcast', entityId: broadcastId, after: { roles, title, body, recipients: ids.length } });
  // Fan out in batches after responding so a large audience does not hold the request open.
  void (async () => {
    for (const batch of chunk(ids, BATCH)) {
      await notify(batch, 'BROADCAST', title, body, { broadcastId, roles, sentById: ctx.userId });
    }
  })().catch((err) => logger.error({ err, broadcastId }, 'broadcast failed'));
  ok(res, { broadcastId, recipients: ids.length, roles, title }, 202);
});

platformRouter.get('/notifications/history', requirePermission(PERMISSIONS.NOTIFICATION_BROADCAST), validate({ query: paginationQuery }), async (req, res) => {
  const q = query<z.infer<typeof paginationQuery>>(req);
  const offset = (q.page - 1) * q.pageSize;
  const [rows, totalRow] = await Promise.all([
    prisma.$queryRaw<Array<{ broadcastId: string; title: string; body: string; roles: unknown; sentAt: Date; recipients: bigint; read: bigint }>>`
      SELECT data->>'broadcastId' AS "broadcastId", MIN(title) AS title, MIN(body) AS body, (ARRAY_AGG(data->'roles'))[1] AS roles,
        MIN("createdAt") AS "sentAt", COUNT(*)::bigint AS recipients, COUNT("readAt")::bigint AS read
      FROM "Notification"
      WHERE type = 'BROADCAST' AND data ? 'broadcastId'
      GROUP BY 1 ORDER BY "sentAt" DESC
      LIMIT ${q.pageSize} OFFSET ${offset}`,
    prisma.$queryRaw<Array<{ n: bigint }>>`SELECT COUNT(DISTINCT data->>'broadcastId')::bigint AS n FROM "Notification" WHERE type = 'BROADCAST' AND data ? 'broadcastId'`,
  ]);
  const ids = rows.map((r) => r.broadcastId);
  const audits = ids.length
    ? await prisma.auditLog.findMany({ where: { action: 'NOTIFICATION_BROADCAST', entityId: { in: ids } }, include: { actor: { select: { fullName: true } } } })
    : [];
  const sentBy = new Map(audits.map((a) => [a.entityId, a.actor?.fullName ?? null]));
  paged(
    res,
    rows.map((r) => ({
      broadcastId: r.broadcastId,
      title: r.title,
      body: r.body,
      roles: Array.isArray(r.roles) ? r.roles : [],
      sentAt: r.sentAt.toISOString(),
      sentByName: sentBy.get(r.broadcastId) ?? null,
      recipients: num(r.recipients),
      read: num(r.read),
    })),
    q.page,
    q.pageSize,
    num(totalRow[0]?.n),
  );
});

// ── Settings ──

platformRouter.get('/settings', requirePermission(PERMISSIONS.SETTINGS_MANAGE), async (_req, res) => {
  const rows = await prisma.appSetting.findMany();
  const stored = new Map(rows.map((r) => [r.key, r]));
  const editorIds = [...new Set(rows.map((r) => r.updatedById).filter((v): v is string => !!v))];
  const editors = new Map((await prisma.user.findMany({ where: { id: { in: editorIds } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  ok(
    res,
    (Object.keys(SETTING_DEFAULTS) as Array<keyof typeof SETTING_DEFAULTS>).map((key) => {
      const row = stored.get(key);
      const defaultValue = SETTING_DEFAULTS[key];
      return {
        key,
        value: row ? { ...defaultValue, ...(row.value as object) } : defaultValue,
        defaultValue,
        isDefault: !row,
        description: row?.description ?? SETTING_DESCRIPTIONS[key],
        updatedAt: row ? row.updatedAt.toISOString() : null,
        updatedByName: row?.updatedById ? editors.get(row.updatedById) ?? null : null,
      };
    }),
  );
});

platformRouter.put(
  '/settings/:key',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validate({ params: z.object({ key: z.string().max(60) }), body: settingUpdateSchema }),
  async (req, res) => {
    const ctx = auth(req);
    const key = param(req, 'key');
    if (!isSettingKey(key)) throw notFound('Setting');
    const parsed = SETTING_SCHEMAS[key].safeParse((req.body as { value: unknown }).value);
    if (!parsed.success) throw badRequest('Please check the highlighted fields', parsed.error.flatten(), 'VALIDATION_ERROR');
    const value = parsed.data as Prisma.InputJsonValue;
    const saved = await tx(async (db) => {
      const before = await db.appSetting.findUnique({ where: { key } });
      const row = await db.appSetting.upsert({
        where: { key },
        update: { value, updatedById: ctx.userId },
        create: { key, value, description: SETTING_DESCRIPTIONS[key], updatedById: ctx.userId },
      });
      await audit({ req, action: 'SETTING_UPDATED', entityType: 'AppSetting', entityId: key, before: before?.value ?? SETTING_DEFAULTS[key], after: value }, db);
      return row;
    });
    invalidateSetting(key);
    ok(res, { key, value: saved.value, updatedAt: saved.updatedAt.toISOString(), updatedByName: ctx.fullName });
  },
);

// ── Audit log (read only: there is deliberately no update or delete endpoint) ──

const auditQuery = paginationQuery.merge(rangeQuery).extend({
  action: z.string().trim().max(60).optional(),
  entityType: z.string().trim().max(60).optional(),
  entityId: z.string().trim().max(120).optional(),
  actorId: z.string().uuid().optional(),
});

platformRouter.get('/audit-logs', requirePermission(PERMISSIONS.AUDIT_READ), validate({ query: auditQuery }), async (req, res) => {
  const q = query<z.infer<typeof auditQuery>>(req);
  const where: Prisma.AuditLogWhereInput = {};
  if (q.action) where.action = q.action.includes('*') ? { startsWith: q.action.replace(/\*+$/, '') } : q.action;
  if (q.entityType) where.entityType = q.entityType;
  if (q.entityId) where.entityId = q.entityId;
  if (q.actorId) where.actorId = q.actorId;
  const range = optionalRange(q);
  if (range) where.createdAt = range;
  if (q.q) {
    where.OR = [
      { actor: { fullName: { contains: q.q, mode: 'insensitive' } } },
      { actor: { email: { contains: q.q, mode: 'insensitive' } } },
      { action: { contains: q.q.toUpperCase() } },
      { entityId: q.q },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, include: { actor: { select: { fullName: true, email: true } } }, ...pageArgs(q.page, q.pageSize) }),
    prisma.auditLog.count({ where }),
  ]);
  paged(
    res,
    rows.map((a) => ({
      id: a.id,
      actorId: a.actorId,
      actorName: a.actor?.fullName ?? (a.actorId ? null : 'System'),
      actorEmail: a.actor?.email ?? null,
      actorRole: a.actorRole,
      action: a.action,
      entityType: a.entityType,
      entityId: a.entityId,
      before: a.before,
      after: a.after,
      ipAddress: a.ipAddress,
      userAgent: a.userAgent,
      createdAt: iso(a.createdAt),
    })),
    q.page,
    q.pageSize,
    total,
  );
});

/** Distinct actions and entity types for the audit filter dropdowns. */
platformRouter.get('/audit-logs/facets', requirePermission(PERMISSIONS.AUDIT_READ), async (_req, res) => {
  const [actions, entities] = await Promise.all([
    prisma.auditLog.findMany({ distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' }, take: 300 }),
    prisma.auditLog.findMany({ distinct: ['entityType'], select: { entityType: true }, orderBy: { entityType: 'asc' }, take: 100 }),
  ]);
  ok(res, { actions: actions.map((a) => a.action), entityTypes: entities.map((e) => e.entityType) });
});
