import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny } from 'zod';
import { badRequest } from '../lib/errors.js';

/**
 * Validates body/query/params with Zod. Parsed values replace the raw input
 * (Express 5 makes req.query read-only, so the parsed query goes to req.validatedQuery).
 */
export function validate(schemas: { body?: ZodTypeAny; query?: ZodTypeAny; params?: ZodTypeAny }) {
  return (req: Request, _res: Response, next: NextFunction) => {
    for (const part of ['body', 'query', 'params'] as const) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = schema.safeParse(req[part] ?? {});
      if (!result.success) {
        return next(badRequest('Please check the highlighted fields', result.error.flatten(), 'VALIDATION_ERROR'));
      }
      if (part === 'query') (req as Request & { validatedQuery: unknown }).validatedQuery = result.data;
      else if (part === 'body') req.body = result.data;
      else Object.assign(req.params, result.data);
    }
    next();
  };
}
