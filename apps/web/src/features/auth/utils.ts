import { ROLE_HOME, type RoleCode } from '@santhe/shared';

/** Most privileged first: a user with several roles lands in the most powerful workspace. */
export const ROLE_PRIORITY: RoleCode[] = [
  'SUPER_ADMIN',
  'SUPPORT_AGENT',
  'WAREHOUSE_MANAGER',
  'WAREHOUSE_STAFF',
  'RETAILER',
  'DELIVERY_PARTNER',
  'CUSTOMER',
];

export function primaryRole(roles: readonly RoleCode[]): RoleCode {
  return ROLE_PRIORITY.find((r) => roles.includes(r)) ?? 'CUSTOMER';
}

export function homeFor(roles: readonly RoleCode[]): string {
  return ROLE_HOME[primaryRole(roles)] ?? '/';
}

/** Only same-origin relative paths are honoured, so `?next=` cannot become an open redirect. */
export function safeNext(next: string | null | undefined): string | null {
  if (!next) return null;
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  if (/^\/(login|register|forgot-password|reset-password)(\/|\?|$)/.test(next)) return null;
  return next;
}

export function postSignInPath(roles: readonly RoleCode[], next: string | null | undefined): string {
  return safeNext(next) ?? homeFor(roles);
}

/** "Asha Kulkarni" → "AK" for the profile avatar. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0]!, parts[parts.length - 1]!] : parts;
  return letters.map((p) => p[0]!.toUpperCase()).join('') || '?';
}

/** VAPID public keys are base64url; PushManager wants raw bytes. */
export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export const OTP_LENGTH = 6;
export const onlyDigits = (v: string, max = OTP_LENGTH) => v.replace(/\D/g, '').slice(0, max);

/** Short, locale-aware date-time ("8 Dec, 4:05 pm"). */
export function formatDateTime(iso: string, locale: 'en' | 'kn'): string {
  return new Intl.DateTimeFormat(locale === 'kn' ? 'kn-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}
