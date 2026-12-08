/**
 * Imported first by main.tsx. In guest-demo builds it replaces the network layer for /api/v1/*
 * with the in-browser demo server; in normal builds it does nothing.
 */
import { DEMO, DEMO_POINT, currentDemoRole, setDemoRole, type DemoRole } from './config';
import { loadFixture, lookup, parseUrl } from './fixtures';
import { DemoError, handle, indexFixture, type DemoMeta } from './engine';

const READ_ONLY = {
  code: 'DEMO_READ_ONLY',
  message: 'This action is turned off in the guest demo. Run SANTHE locally to try it with a real database.',
};

const indexed = new Set<string>();

async function fixturesFor(role: DemoRole | null) {
  const names: DemoRole[] = role && role !== 'customer' ? [role, 'customer'] : ['customer'];
  const list = await Promise.all(names.map((n) => loadFixture(n)));
  names.forEach((n, i) => {
    if (!indexed.has(n)) {
      indexFixture(list[i]!);
      indexed.add(n);
    }
  });
  return list;
}

function json(status: number, body: unknown) {
  const isText = typeof body === 'string';
  return new Response(isText ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': isText ? 'text/html; charset=utf-8' : 'application/json' },
  });
}

async function readBody(input: RequestInfo | URL, init?: RequestInit): Promise<unknown> {
  let text: string | null = null;
  if (input instanceof Request) text = await input.clone().text();
  else if (typeof init?.body === 'string') text = init.body;
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function serve(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const { path, params } = parseUrl(url);
  const role = currentDemoRole();
  // a short pause so loading states are visible, as with a real network
  await new Promise((r) => setTimeout(r, 120));

  if (path.startsWith('/auth/')) {
    if (path === '/auth/refresh' || path === '/auth/me') {
      if (!role) return json(401, { error: { code: 'UNAUTHORIZED', message: 'Choose a guest role to continue' } });
      const me = lookup(await fixturesFor(role), '/auth/me', new Map()) as { data?: unknown } | undefined;
      if (!me?.data) return json(401, { error: { code: 'UNAUTHORIZED', message: 'Guest role unavailable' } });
      return path === '/auth/me' ? json(200, me) : json(200, { data: { accessToken: `demo-${role}`, expiresIn: 86400, user: me.data } });
    }
    if (path === '/auth/logout') {
      setDemoRole(null);
      return json(200, { data: { ok: true } });
    }
    return json(403, { error: { code: 'DEMO_GUEST_ONLY', message: 'Sign-in is replaced by guest roles in this demo. Pick a role on the guest page.' } });
  }

  const fixtures = await fixturesFor(role);
  const meta = (await loadFixture('meta')) as unknown as DemoMeta;
  try {
    const result = handle(method, path, params, await readBody(input, init), { role, fixtures, meta });
    if (result) return json(result.status, result.body);
  } catch (e) {
    if (e instanceof DemoError) return json(e.status, { error: { code: e.code, message: e.message, details: e.details } });
    throw e;
  }

  if (method === 'GET') {
    const hit = lookup(fixtures, path, params);
    if (hit !== undefined) return json(200, hit);
    return json(404, { error: { code: 'NOT_FOUND', message: 'This page has no recorded data in the guest demo.' } });
  }
  return json(403, { error: READ_ONLY });
}

if (DEMO) {
  // Start at the Gadag delivery point the demo data was recorded at.
  try {
    if (!localStorage.getItem('santhe:deliveryPoint')) localStorage.setItem('santhe:deliveryPoint', JSON.stringify(DEMO_POINT));
  } catch {
    /* ignore */
  }
  const realFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    return url.includes('/api/v1/') ? serve(input, init) : realFetch(input, init);
  };
}
