import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';

export interface StoredFile {
  url: string;
  key: string;
}

export interface StorageDriver {
  readonly name: string;
  put(buffer: Buffer, opts: { folder: string; extension: string; contentType: string }): Promise<StoredFile>;
}

export const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');

/** Development driver: writes into apps/api/uploads and serves via /uploads. */
class LocalStorage implements StorageDriver {
  readonly name = 'local';
  async put(buffer: Buffer, opts: { folder: string; extension: string }) {
    const key = `${opts.folder}/${crypto.randomUUID()}.${opts.extension}`;
    const full = path.join(UPLOAD_DIR, key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, buffer);
    return { key, url: `${env.PUBLIC_API_URL}/uploads/${key}` };
  }
}

/** S3 / Cloudinary drivers are pending configuration. Add the SDK and implement put(). */
class PendingStorage implements StorageDriver {
  constructor(readonly name: string) {}
  async put(): Promise<StoredFile> {
    throw new Error(`Storage driver "${this.name}" is pending configuration – see src/integrations/storage.ts`);
  }
}

export const storage: StorageDriver = env.STORAGE_DRIVER === 'local' ? new LocalStorage() : new PendingStorage(env.STORAGE_DRIVER);
