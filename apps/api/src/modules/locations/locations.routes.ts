import { Router } from 'express';
import { z } from 'zod';
import { pincode, serviceabilityQuery } from '@santhe/shared';
import { validate } from '../../middleware/validate.js';
import { badRequest } from '../../lib/errors.js';
import { ok, query } from '../../lib/http.js';
import { listActiveLocations, pincodeLookup, serviceability } from './locations.service.js';

/** Public location endpoints (admin CRUD for locations/zones lives in the admin module). */
export const locationsRouter = Router();

locationsRouter.get('/', async (_req, res) => {
  ok(res, await listActiveLocations());
});

locationsRouter.get('/serviceability', validate({ query: serviceabilityQuery }), async (req, res) => {
  const { lat, lng } = query<z.infer<typeof serviceabilityQuery>>(req);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw badRequest('Enter a valid location', undefined, 'VALIDATION_ERROR');
  }
  ok(res, await serviceability({ lat, lng }));
});

locationsRouter.get('/pincode/:code', validate({ params: z.object({ code: pincode }) }), async (req, res) => {
  ok(res, await pincodeLookup(req.params.code as string));
});
