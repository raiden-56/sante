import { store } from '@/app/store';
import { API_BASE } from '@/shared/api/baseApi';

/**
 * Download a file from the API with the in-memory bearer token (CSV exports cannot use a plain link,
 * because the access token is not a cookie). Throws with the API's message on failure.
 */
export async function downloadFromApi(path: string, fallbackName: string): Promise<void> {
  const token = store.getState().auth.accessToken;
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) {
    const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(json?.error?.message ?? `Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const name = /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
