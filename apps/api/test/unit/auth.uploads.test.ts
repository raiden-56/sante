import { describe, expect, it } from 'vitest';
import { acceptUpload, allowedKinds, detectFileType } from '../../src/modules/uploads/magic.js';

const pad = (arr: number[]) => Uint8Array.from([...arr, ...new Array<number>(16).fill(0)]);
const ascii = (s: string) => pad([...Buffer.from(s)]);

const JPEG = pad([0xff, 0xd8, 0xff, 0xe0]);
const PNG = pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP = pad([...Buffer.from('RIFF'), 0x24, 0, 0, 0, ...Buffer.from('WEBPVP8 ')]);
const PDF = ascii('%PDF-1.7\n');
const SVG = ascii('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
const GIF = ascii('GIF89a');
const HTML = ascii('<!doctype html><script>alert(1)</script>');

describe('detectFileType (magic bytes)', () => {
  it('recognises allowed formats', () => {
    expect(detectFileType(JPEG)?.mime).toBe('image/jpeg');
    expect(detectFileType(PNG)?.extension).toBe('png');
    expect(detectFileType(WEBP)?.kind).toBe('webp');
    expect(detectFileType(PDF)?.mime).toBe('application/pdf');
  });

  it('rejects SVG, GIF, HTML and truncated files', () => {
    expect(detectFileType(SVG)).toBeNull();
    expect(detectFileType(GIF)).toBeNull();
    expect(detectFileType(HTML)).toBeNull();
    expect(detectFileType(Uint8Array.from([0xff, 0xd8]))).toBeNull();
    expect(detectFileType(new Uint8Array())).toBeNull();
  });

  it('does not accept RIFF containers that are not WebP (e.g. WAV)', () => {
    expect(detectFileType(pad([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WAVEfmt ')]))).toBeNull();
  });
});

describe('acceptUpload (per folder)', () => {
  it('allows PDFs only for documents and tickets', () => {
    expect(acceptUpload('documents', PDF)?.kind).toBe('pdf');
    expect(acceptUpload('tickets', PDF)?.kind).toBe('pdf');
    expect(acceptUpload('products', PDF)).toBeNull();
    expect(acceptUpload('avatars', PDF)).toBeNull();
    expect(acceptUpload('qr', PDF)).toBeNull();
  });

  it('allows images in every folder', () => {
    for (const folder of ['products', 'shops', 'qr', 'documents', 'tickets', 'avatars'] as const) {
      expect(acceptUpload(folder, PNG)?.kind).toBe('png');
      expect(allowedKinds(folder)).toContain('webp');
    }
  });

  it('never accepts SVG', () => {
    expect(acceptUpload('documents', SVG)).toBeNull();
  });
});
