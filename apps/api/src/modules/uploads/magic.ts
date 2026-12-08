/**
 * File-type detection from magic bytes. The client-sent MIME type and file name are never trusted.
 * SVG (scriptable XML) and everything else not listed here is rejected.
 */

export const UPLOAD_FOLDERS = ['products', 'shops', 'qr', 'documents', 'tickets', 'avatars'] as const;
export type UploadFolder = (typeof UPLOAD_FOLDERS)[number];

export type DetectedKind = 'jpeg' | 'png' | 'webp' | 'pdf';

export interface DetectedType {
  kind: DetectedKind;
  mime: string;
  extension: string;
}

const TYPES: Record<DetectedKind, DetectedType> = {
  jpeg: { kind: 'jpeg', mime: 'image/jpeg', extension: 'jpg' },
  png: { kind: 'png', mime: 'image/png', extension: 'png' },
  webp: { kind: 'webp', mime: 'image/webp', extension: 'webp' },
  pdf: { kind: 'pdf', mime: 'application/pdf', extension: 'pdf' },
};

const startsWith = (buf: Uint8Array, sig: number[], offset = 0) =>
  buf.length >= offset + sig.length && sig.every((b, i) => buf[offset + i] === b);

export function detectFileType(buf: Uint8Array): DetectedType | null {
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return TYPES.jpeg;
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return TYPES.png;
  // RIFF....WEBP
  if (startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8)) return TYPES.webp;
  // %PDF-
  if (startsWith(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return TYPES.pdf;
  return null;
}

/** Images everywhere; PDFs only where documents make sense (KYC documents, support attachments). */
export function allowedKinds(folder: UploadFolder): DetectedKind[] {
  return folder === 'documents' || folder === 'tickets' ? ['jpeg', 'png', 'webp', 'pdf'] : ['jpeg', 'png', 'webp'];
}

export function acceptUpload(folder: UploadFolder, buf: Uint8Array): DetectedType | null {
  const type = detectFileType(buf);
  return type && allowedKinds(folder).includes(type.kind) ? type : null;
}
