import { describe, expect, it } from 'vitest';
import {
  BENIGN_REUSE_WINDOW_MS,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  REFRESH_COOKIE_PATH,
  attemptsLeftAfterFailure,
  challengeFromClientData,
  clearOptions,
  csrfCookieOptions,
  csrfMatches,
  describeUserAgent,
  deviceLabel,
  maskPhone,
  otpMaterial,
  otpState,
  randomToken,
  refreshCookieOptions,
  refreshVerdict,
  resendWaitSeconds,
} from '../../src/modules/auth/auth.policy.js';

const now = new Date('2026-12-08T10:00:00.000Z');
const ago = (ms: number) => new Date(now.getTime() - ms);
const ahead = (ms: number) => new Date(now.getTime() + ms);

describe('cookies', () => {
  it('refresh cookie is httpOnly, strict, scoped to the auth path', () => {
    const o = refreshCookieOptions({ secure: true, maxAgeMs: 1000 });
    expect(o).toMatchObject({ httpOnly: true, sameSite: 'strict', secure: true, path: REFRESH_COOKIE_PATH, maxAge: 1000 });
    expect(REFRESH_COOKIE_PATH).toBe('/api/v1/auth');
  });

  it('csrf cookie is readable by JS and site-wide', () => {
    const o = csrfCookieOptions({ secure: false, maxAgeMs: 1000 });
    expect(o).toMatchObject({ httpOnly: false, sameSite: 'strict', secure: false, path: '/' });
  });

  it('clear options keep path and flags but drop maxAge', () => {
    const o = clearOptions(refreshCookieOptions({ secure: true, maxAgeMs: 1000 }));
    expect(o.maxAge).toBeUndefined();
    expect(o.path).toBe('/api/v1/auth');
    expect(o.httpOnly).toBe(true);
  });

  it('random tokens are url-safe and long', () => {
    const t = randomToken(48);
    expect(t).toMatch(/^[A-Za-z0-9_-]{64}$/);
    expect(randomToken(48)).not.toBe(t);
  });
});

describe('csrfMatches', () => {
  const token = 'abcdefghijklmnopqrstuvwxyz012345';
  it('accepts an identical header', () => expect(csrfMatches(token, token)).toBe(true));
  it('rejects a missing header or cookie', () => {
    expect(csrfMatches(token, undefined)).toBe(false);
    expect(csrfMatches(undefined, token)).toBe(false);
    expect(csrfMatches('', '')).toBe(false);
  });
  it('rejects a different value of the same length', () => expect(csrfMatches(token, token.replace('a', 'b'))).toBe(false));
  it('rejects a different length', () => expect(csrfMatches(token, `${token}x`)).toBe(false));
  it('rejects too-short tokens', () => expect(csrfMatches('short', 'short')).toBe(false));
  it('rejects non-string values', () => expect(csrfMatches(['a'], ['a'])).toBe(false));
});

describe('refreshVerdict', () => {
  const live = { rotatedAt: null, revokedAt: null, expiresAt: ahead(60_000) };
  it('accepts a live token', () => expect(refreshVerdict(live, now).kind).toBe('ok'));
  it('rejects an expired token', () => expect(refreshVerdict({ ...live, expiresAt: ago(1) }, now).kind).toBe('expired'));
  it('rejects a revoked token', () => expect(refreshVerdict({ ...live, revokedAt: ago(1000) }, now).kind).toBe('revoked'));
  it('treats reuse just after rotation as a multi-tab race', () => {
    expect(refreshVerdict({ ...live, rotatedAt: ago(5_000), revokedAt: ago(5_000) }, now).kind).toBe('race');
  });
  it('treats reuse after the window as token theft', () => {
    const t = ago(BENIGN_REUSE_WINDOW_MS);
    expect(refreshVerdict({ ...live, rotatedAt: t, revokedAt: t }, now).kind).toBe('reuse');
  });
});

describe('OTP rules', () => {
  it('enforces the resend cooldown', () => {
    expect(resendWaitSeconds(null, now)).toBe(0);
    expect(resendWaitSeconds(ago(10_000), now)).toBe(20);
    expect(resendWaitSeconds(ago(29_500), now)).toBe(1);
    expect(resendWaitSeconds(ago(OTP_RESEND_COOLDOWN_MS), now)).toBe(0);
  });

  it('classifies codes', () => {
    const fresh = { expiresAt: ahead(OTP_TTL_MS), attempts: 0, consumedAt: null };
    expect(otpState(null, now)).toBe('missing');
    expect(otpState(fresh, now)).toBe('usable');
    expect(otpState({ ...fresh, consumedAt: ago(1) }, now)).toBe('consumed');
    expect(otpState({ ...fresh, expiresAt: now }, now)).toBe('expired');
    expect(otpState({ ...fresh, attempts: OTP_MAX_ATTEMPTS - 1 }, now)).toBe('usable');
    expect(otpState({ ...fresh, attempts: OTP_MAX_ATTEMPTS }, now)).toBe('locked');
  });

  it('counts remaining attempts after a failure', () => {
    expect(attemptsLeftAfterFailure(0)).toBe(4);
    expect(attemptsLeftAfterFailure(4)).toBe(0);
    expect(attemptsLeftAfterFailure(9)).toBe(0);
  });

  it('binds the code to the phone number', () => {
    expect(otpMaterial('+919900000010', '123456')).not.toBe(otpMaterial('+919900000011', '123456'));
  });

  it('masks phone numbers', () => expect(maskPhone('+919900000010')).toBe('+91••••••0010'));
});

describe('device labels', () => {
  it('describes common user agents', () => {
    expect(
      describeUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'),
    ).toBe('Chrome on Android');
    expect(
      describeUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari on iOS');
    expect(describeUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Edge on Windows');
    expect(describeUserAgent(undefined)).toBeNull();
  });

  it('prefers an explicit device name', () => {
    expect(deviceLabel('  Asha phone  ', 'Chrome')).toBe('Asha phone');
    expect(deviceLabel('', 'Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0')).toBe('Firefox on Linux');
  });
});

describe('challengeFromClientData', () => {
  it('extracts the challenge', () => {
    const json = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: 'abc123', origin: 'http://localhost:5180' })).toString(
      'base64url',
    );
    expect(challengeFromClientData(json)).toBe('abc123');
  });
  it('returns null for garbage', () => {
    expect(challengeFromClientData('not-json')).toBeNull();
    expect(challengeFromClientData(42)).toBeNull();
    expect(challengeFromClientData(Buffer.from('{}').toString('base64url'))).toBeNull();
  });
});
