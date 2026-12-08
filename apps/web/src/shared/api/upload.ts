import { store } from '@/app/store';
import { API_BASE } from './baseApi';

export type UploadFolder = 'products' | 'shops' | 'qr' | 'documents' | 'tickets' | 'avatars';

export interface UploadedFile {
  url: string;
  key: string;
}

/**
 * Uploads one file to POST /api/v1/uploads (multipart: `file`, `folder`).
 * Images are downscaled client-side first to save mobile data.
 */
export async function uploadFile(file: File, folder: UploadFolder): Promise<UploadedFile> {
  const body = new FormData();
  const prepared = file.type.startsWith('image/') && file.type !== 'image/svg+xml' ? await downscale(file, 1600) : file;
  body.append('folder', folder);
  body.append('file', prepared, file.name);
  const token = store.getState().auth.accessToken;
  const res = await fetch(`${API_BASE}/uploads`, {
    method: 'POST',
    body,
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  const json = (await res.json().catch(() => null)) as { data?: UploadedFile; error?: { message: string } } | null;
  if (!res.ok || !json?.data) throw new Error(json?.error?.message ?? 'Upload failed');
  return json.data;
}

async function downscale(file: File, maxSide: number): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 1_500_000) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b ?? file), 'image/webp', 0.85));
  } catch {
    return file;
  }
}
