import { describe, expect, it } from 'vitest';
import {
  autoRejectCutoff,
  cleanupCutoffs,
  isLowStock,
  isOfferExpired,
  istMidnight,
  istParts,
  istWeekStart,
  lowStockKey,
  offerExpiryCutoff,
  settlementWindow,
  shouldAlertLowStock,
} from '../../src/jobs/time.js';

describe('IST calendar helpers', () => {
  it('reads wall-clock parts in IST', () => {
    // 2026-12-06T20:00Z = Monday 7 Dec 01:30 IST
    const p = istParts(new Date('2026-12-06T20:00:00Z'));
    expect(p).toMatchObject({ year: 2026, month: 11, day: 7, weekday: 1, hour: 1, minute: 30 });
  });

  it('finds IST midnight and the IST week start (Monday)', () => {
    expect(istMidnight(new Date('2026-12-09T10:00:00Z')).toISOString()).toBe('2026-12-08T18:30:00.000Z');
    // Sunday 13 Dec 2026 23:00 IST still belongs to the week starting Monday 7 Dec.
    expect(istWeekStart(new Date('2026-12-13T17:30:00Z')).toISOString()).toBe('2026-12-06T18:30:00.000Z');
  });
});

describe('settlementWindow', () => {
  it('is null before Monday 02:00 IST', () => {
    expect(settlementWindow(new Date('2026-12-06T20:00:00Z'))).toBeNull(); // Mon 01:30 IST
    expect(settlementWindow(new Date('2026-12-08T06:00:00Z'))).toBeNull(); // Tuesday
    expect(settlementWindow(new Date('2026-12-06T12:00:00Z'))).toBeNull(); // Sunday
  });

  it('returns the previous Monday–Monday IST week from Monday 02:00 IST', () => {
    const w = settlementWindow(new Date('2026-12-06T20:30:00Z')); // Mon 7 Dec 02:00 IST
    expect(w?.start.toISOString()).toBe('2026-11-29T18:30:00.000Z'); // Mon 30 Nov 00:00 IST
    expect(w?.end.toISOString()).toBe('2026-12-06T18:30:00.000Z'); // Mon 7 Dec 00:00 IST
    const later = settlementWindow(new Date('2026-12-07T15:00:00Z')); // Mon 20:30 IST: same window
    expect(later).toEqual(w);
  });
});

describe('thresholds', () => {
  const now = new Date('2026-12-08T10:00:00Z');

  it('expires rider offers after 90 seconds', () => {
    expect(offerExpiryCutoff(now).toISOString()).toBe('2026-12-08T09:58:30.000Z');
    expect(isOfferExpired(new Date('2026-12-08T09:58:31Z'), now)).toBe(false);
    expect(isOfferExpired(new Date('2026-12-08T09:58:29Z'), now)).toBe(true);
  });

  it('auto-rejects PLACED orders older than the configured minutes (min 1)', () => {
    expect(autoRejectCutoff(now, 10).toISOString()).toBe('2026-12-08T09:50:00.000Z');
    expect(autoRejectCutoff(now, 0).toISOString()).toBe('2026-12-08T09:59:00.000Z');
  });

  it('flags listed items at or below their low-stock level', () => {
    expect(isLowStock({ availableQty: 5, lowStockAt: 5, isListed: true })).toBe(true);
    expect(isLowStock({ availableQty: 6, lowStockAt: 5, isListed: true })).toBe(false);
    expect(isLowStock({ availableQty: 0, lowStockAt: 5, isListed: false })).toBe(false);
  });

  it('alerts at most once per item per 12 hours', () => {
    expect(shouldAlertLowStock(null, now)).toBe(true);
    expect(shouldAlertLowStock(new Date(now.getTime() - 11 * 3600_000), now)).toBe(false);
    expect(shouldAlertLowStock(new Date(now.getTime() - 12 * 3600_000), now)).toBe(true);
    expect(lowStockKey('shop-1', 'var-9')).toBe('shop-1:var-9');
  });

  it('computes cleanup retention cut-offs', () => {
    const c = cleanupCutoffs(now);
    expect(c.expiredBefore).toEqual(now);
    expect(c.sessionsExpiredBefore.toISOString()).toBe('2026-12-01T10:00:00.000Z');
    expect(c.idempotencyBefore.toISOString()).toBe('2026-12-06T10:00:00.000Z');
  });
});
