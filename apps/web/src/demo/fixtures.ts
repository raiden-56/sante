import { BASE, type DemoRole } from './config';

/** Recorded API responses: key = path without /api/v1 plus sorted query string → `{ data, meta? }`. */
type Fixture = Record<string, unknown>;

const cache = new Map<string, Promise<Fixture>>();

function rewriteUploads(text: string): string {
  // Files the API served from /uploads (sample QR codes) are shipped under public/demo/uploads.
  // Recordings hold them either as absolute API URLs or as root-relative "/uploads/…" strings;
  // both must point under the app's base path, or GitHub Pages serves them from the domain root.
  return text
    .replace(/https?:\/\/localhost:4000\/uploads\//g, `${BASE}demo/uploads/`)
    .replace(/"\/uploads\//g, `"${BASE}demo/uploads/`);
}

export function loadFixture(name: DemoRole | 'meta'): Promise<Fixture> {
  let p = cache.get(name);
  if (!p) {
    p = fetch(`${BASE}demo/data/${name}.json`)
      .then((r) => (r.ok ? r.text() : '{}'))
      .then((t) => JSON.parse(rewriteUploads(t)) as Fixture)
      .catch(() => ({}));
    cache.set(name, p);
  }
  return p;
}

export function parseUrl(url: string) {
  const u = new URL(url, 'http://demo');
  const path = u.pathname.replace(/^.*\/api\/v1/, '');
  const params = new Map([...u.searchParams.entries()]);
  return { path, params };
}

function keyOf(path: string, params: Map<string, string>) {
  const qs = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  return path + (qs ? `?${qs}` : '');
}

/**
 * Finds the best recorded response for a GET. Exact match first; otherwise the recorded variant of
 * the same path that shares the most query parameters (so filters degrade gracefully). Later pages
 * that were never recorded come back empty instead of repeating page 1.
 */
export function lookup(fixtures: Fixture[], path: string, params: Map<string, string>): unknown | undefined {
  const exact = keyOf(path, params);
  for (const f of fixtures) if (exact in f) return f[exact];

  const page = Number(params.get('page') ?? '1');
  let best: { score: number; value: unknown } | null = null;
  for (const f of fixtures) {
    for (const [key, value] of Object.entries(f)) {
      const [kPath, kQs = ''] = key.split('?');
      if (kPath !== path) continue;
      const kParams = new URLSearchParams(kQs);
      if (Number(kParams.get('page') ?? '1') !== 1) continue;
      let score = 0;
      for (const [k, v] of params) if (kParams.get(k) === v) score += 2;
      for (const k of kParams.keys()) if (!params.has(k)) score -= 1;
      if (!best || score > best.score) best = { score, value };
    }
  }
  if (best && page > 1) {
    const v = best.value as { data?: unknown; meta?: { pageSize?: number; total?: number; totalPages?: number } };
    if (Array.isArray(v.data) && v.meta) return { data: [], meta: { ...v.meta, page } };
  }
  return best?.value;
}
