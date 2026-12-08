import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth, auth } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { AppError, badRequest } from '../../lib/errors.js';
import { ok } from '../../lib/http.js';
import { logger } from '../../lib/logger.js';
import { storage } from '../../integrations/storage.js';
import { UPLOAD_FOLDERS, acceptUpload, allowedKinds, type UploadFolder } from './magic.js';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 } });

/** Runs multer and turns its errors into the API's error envelope. */
function singleFile(req: Request, res: Response, next: NextFunction) {
  upload.single('file')(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') return next(new AppError(413, 'FILE_TOO_LARGE', 'Files must be 5 MB or smaller.'));
      return next(badRequest('Send exactly one file in the "file" field.', { reason: err.code }, 'UPLOAD_INVALID'));
    }
    next(err);
  });
}

export const uploadRouter = Router();

uploadRouter.post(
  '/',
  requireAuth,
  singleFile,
  validate({ body: z.object({ folder: z.enum(UPLOAD_FOLDERS) }) }),
  async (req, res) => {
    const ctx = auth(req);
    const folder = req.body.folder as UploadFolder;
    const file = req.file;
    if (!file || file.size === 0) throw badRequest('Choose a file to upload.', undefined, 'UPLOAD_MISSING');
    const type = acceptUpload(folder, file.buffer);
    if (!type) {
      const allowed = allowedKinds(folder).map((k) => k.toUpperCase()).join(', ');
      throw new AppError(415, 'UNSUPPORTED_FILE', `Only ${allowed} files can be uploaded here.`);
    }
    let stored;
    try {
      stored = await storage.put(file.buffer, { folder, extension: type.extension, contentType: type.mime });
    } catch (err) {
      logger.error({ err, folder }, 'storage put failed');
      throw new AppError(503, 'STORAGE_UNAVAILABLE', 'File storage is not available right now. Please try again later.');
    }
    logger.info({ userId: ctx.userId, folder, key: stored.key, bytes: file.size }, 'file uploaded');
    ok(res, { url: stored.url, key: stored.key }, 201);
  },
);
