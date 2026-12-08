import type { Request, Response } from 'express';
import type { PageMeta } from '@santhe/shared';

export const ok = <T>(res: Response, data: T, status = 200) => res.status(status).json({ data });

export const paged = <T>(res: Response, data: T[], page: number, pageSize: number, total: number) => {
  const meta: PageMeta = { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
  return res.json({ data, meta });
};

export const pageArgs = (page: number, pageSize: number) => ({ skip: (page - 1) * pageSize, take: pageSize });

export const clientIp = (req: Request) =>
  (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ?? req.socket.remoteAddress ?? null;

/** Typed access to validated request parts populated by the validate() middleware. */
export const body = <T>(req: Request) => req.body as T;
export const query = <T>(req: Request) => (req as Request & { validatedQuery: T }).validatedQuery;

export const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function randomCode(prefix: string): string {
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  const rnd = Math.floor(Math.random() * 36 ** 3)
    .toString(36)
    .toUpperCase()
    .padStart(3, '0');
  return `${prefix}${ts}${rnd}`;
}
