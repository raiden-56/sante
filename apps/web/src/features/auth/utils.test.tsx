import { describe, expect, it } from 'vitest';
import { homeFor, initials, postSignInPath, primaryRole, safeNext, urlBase64ToUint8Array } from './utils';

describe('post sign-in routing', () => {
  it('picks the most privileged role', () => {
    expect(primaryRole(['CUSTOMER', 'RETAILER'])).toBe('RETAILER');
    expect(primaryRole(['CUSTOMER', 'DELIVERY_PARTNER', 'RETAILER'])).toBe('RETAILER');
    expect(primaryRole(['WAREHOUSE_STAFF', 'SUPPORT_AGENT'])).toBe('SUPPORT_AGENT');
    expect(primaryRole([])).toBe('CUSTOMER');
  });

  it('maps roles to their home', () => {
    expect(homeFor(['CUSTOMER'])).toBe('/');
    expect(homeFor(['CUSTOMER', 'SUPER_ADMIN'])).toBe('/admin');
    expect(homeFor(['WAREHOUSE_MANAGER'])).toBe('/warehouse');
    expect(homeFor(['DELIVERY_PARTNER', 'CUSTOMER'])).toBe('/delivery');
  });

  it('honours a safe ?next= and ignores open redirects', () => {
    expect(postSignInPath(['CUSTOMER'], '/checkout?step=2')).toBe('/checkout?step=2');
    expect(safeNext('https://evil.example')).toBeNull();
    expect(safeNext('//evil.example')).toBeNull();
    expect(safeNext('/\\evil.example')).toBeNull();
    expect(safeNext('/login?next=/x')).toBeNull();
    expect(postSignInPath(['RETAILER'], 'javascript:alert(1)')).toBe('/retailer');
  });
});

describe('helpers', () => {
  it('builds avatar initials', () => {
    expect(initials('Asha Kulkarni')).toBe('AK');
    expect(initials('Meera')).toBe('M');
    expect(initials('  ')).toBe('?');
  });

  it('decodes base64url VAPID keys', () => {
    expect(Array.from(urlBase64ToUint8Array('AQID_w'))).toEqual([1, 2, 3, 255]);
  });
});
