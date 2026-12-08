/**
 * Records real API responses for the GitHub Pages guest demo.
 *
 *   node scripts/demo-recorder.mjs            (listens on :4001, forwards to the API on :4000)
 *   API_PROXY=http://localhost:4001 pnpm dev  (point the web dev server at the recorder)
 *
 * Every successful GET /api/v1/* JSON response is stored under the current label
 * (set with `GET /__label/<name>`). `GET /__save` writes public/demo/data/<label>.json.
 * Auth token responses are never recorded.
 */
import http from 'node:http';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const TARGET = process.env.API_TARGET ?? 'http://localhost:4000';
const PORT = Number(process.env.RECORDER_PORT ?? 4001);
const OUT = path.resolve(process.cwd(), 'public/demo/data');
const SKIP = [/^\/api\/v1\/auth\/(refresh|login|register|otp|passkeys|google|logout|reset|forgot|change)/];

let label = 'customer';
/** label → key → body */
const store = new Map();

function load(l) {
  if (store.has(l)) return store.get(l);
  const file = path.join(OUT, `${l}.json`);
  const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  store.set(l, data);
  return data;
}

function keyOf(url) {
  const u = new URL(url, 'http://x');
  const params = [...u.searchParams.entries()].sort(([a], [b]) => a.localeCompare(b));
  const qs = params.map(([k, v]) => `${k}=${v}`).join('&');
  return u.pathname.replace(/^\/api\/v1/, '') + (qs ? `?${qs}` : '');
}

const server = http.createServer((req, res) => {
  const url = req.url ?? '/';
  if (url.startsWith('/__label/')) {
    label = decodeURIComponent(url.slice('/__label/'.length));
    load(label);
    res.end(`label=${label}\n`);
    return;
  }
  if (url === '/__save') {
    mkdirSync(OUT, { recursive: true });
    const lines = [];
    for (const [l, data] of store) {
      writeFileSync(path.join(OUT, `${l}.json`), JSON.stringify(data));
      lines.push(`${l}: ${Object.keys(data).length} responses`);
    }
    res.end(lines.join('\n') + '\n');
    return;
  }
  if (url === '/__stats') {
    res.end([...store].map(([l, d]) => `${l}: ${Object.keys(d).length}`).join('\n') + '\n');
    return;
  }

  const target = new URL(url, TARGET);
  const upstream = http.request(target, { method: req.method, headers: { ...req.headers, host: target.host } }, (up) => {
    const chunks = [];
    up.on('data', (c) => chunks.push(c));
    up.on('end', () => {
      const body = Buffer.concat(chunks);
      const isJson = (up.headers['content-type'] ?? '').includes('application/json');
      if (req.method === 'GET' && up.statusCode === 200 && isJson && url.startsWith('/api/v1/') && !SKIP.some((re) => re.test(url))) {
        try {
          load(label)[keyOf(url)] = JSON.parse(body.toString('utf8'));
        } catch {
          /* not JSON */
        }
      }
      res.writeHead(up.statusCode ?? 502, up.headers);
      res.end(body);
    });
  });
  upstream.on('error', (e) => {
    res.writeHead(502);
    res.end(String(e));
  });
  req.pipe(upstream);
});

server.listen(PORT, () => console.log(`[demo-recorder] :${PORT} → ${TARGET}, writing to ${OUT}`));
