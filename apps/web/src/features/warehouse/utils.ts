import { store } from '@/app/store';
import { API_BASE } from '@/shared/api/baseApi';

/**
 * Download an authenticated CSV (or any file) from the API: fetch with the bearer token, then save the blob.
 * The access token is never put in a URL.
 */
export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const token = store.getState().auth.accessToken;
  const res = await fetch(`${API_BASE}${path}`, { credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? `Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "2026-12-08" for date inputs, in IST. */
export function isoDay(d: Date = new Date()): string {
  return new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** Start of an IST calendar day as an ISO instant (for from/to query params). */
export function istStart(day: string): string {
  return new Date(`${day}T00:00:00+05:30`).toISOString();
}

export function fmtDate(iso: string | null | undefined, locale: string, withTime = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const loc = locale === 'kn' ? 'kn-IN' : 'en-IN';
  return withTime ? d.toLocaleString(loc, { dateStyle: 'medium', timeStyle: 'short' }) : d.toLocaleDateString(loc, { dateStyle: 'medium' });
}

export const minutesSince = (iso: string, now = Date.now()) => Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
