import { describe, expect, it } from 'vitest';
import { deliveryLocales } from './locales';
import {
  attemptsLeftFrom,
  currentTaskStep,
  googleMapsDirectionsUrl,
  newIdempotencyKey,
  offerSecondsLeft,
  osmUrl,
  otpDigits,
  rupeesInputToPaise,
  shouldSendLocation,
  telHref,
} from './utils';

describe('delivery utils', () => {
  it('builds Google Maps and OSM links with lat,lng', () => {
    const dest = { lat: 15.431, lng: 75.635 };
    expect(googleMapsDirectionsUrl(dest)).toBe('https://www.google.com/maps/dir/?api=1&destination=15.431000,75.635000&travelmode=driving');
    expect(googleMapsDirectionsUrl(dest, { lat: 15.4, lng: 75.6 })).toContain('origin=15.400000,75.600000');
    expect(osmUrl(dest)).toBe('https://www.openstreetmap.org/?mlat=15.431000&mlon=75.635000#map=17/15.431000/75.635000');
    expect(osmUrl(dest, { lat: 15.4, lng: 75.6 })).toContain('route=15.400000,75.600000%3B15.431000,75.635000');
  });

  it('counts down the 60-second offer window', () => {
    const offeredAt = '2026-12-08T10:00:00.000Z';
    const t0 = Date.parse(offeredAt);
    expect(offerSecondsLeft(offeredAt, t0)).toBe(60);
    expect(offerSecondsLeft(offeredAt, t0 + 15_500)).toBe(45);
    expect(offerSecondsLeft(offeredAt, t0 + 61_000)).toBe(0);
    // Server clock slightly ahead never shows more than the window.
    expect(offerSecondsLeft(offeredAt, t0 - 5_000)).toBe(60);
  });

  it('throttles location updates to one per 15 s', () => {
    expect(shouldSendLocation(null, 1000)).toBe(true);
    expect(shouldSendLocation(1000, 10_000)).toBe(false);
    expect(shouldSendLocation(1000, 16_000)).toBe(true);
  });

  it('parses rupee input into paise', () => {
    expect(rupeesInputToPaise('245')).toBe(24500);
    expect(rupeesInputToPaise('245.5')).toBe(24550);
    expect(rupeesInputToPaise(' 1,245.05 ')).toBe(124505);
    expect(rupeesInputToPaise('12.345')).toBeNull();
    expect(rupeesInputToPaise('abc')).toBeNull();
    expect(rupeesInputToPaise('')).toBeNull();
  });

  it('derives the task step', () => {
    expect(currentTaskStep('ACCEPTED', 'RIDER_ASSIGNED', 'PENDING')).toBe(0);
    expect(currentTaskStep('PICKED_UP', 'PICKED_UP', 'PENDING')).toBe(1);
    expect(currentTaskStep('PICKED_UP', 'OUT_FOR_DELIVERY', 'AWAITING_VERIFICATION')).toBe(2);
    expect(currentTaskStep('PICKED_UP', 'OUT_FOR_DELIVERY', 'VERIFIED')).toBe(4);
    expect(currentTaskStep('DELIVERED', 'DELIVERED', 'VERIFIED')).toBe(5);
  });

  it('misc helpers', () => {
    expect(attemptsLeftFrom('Incorrect OTP. 3 attempts left.')).toBe(3);
    expect(attemptsLeftFrom('Something else')).toBeNull();
    expect(otpDigits('12-3a45')).toEqual(['1', '2', '3', '4']);
    expect(telHref('+91 99000 00010')).toBe('tel:+919900000010');
    expect(telHref('')).toBeNull();
    expect(newIdempotencyKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('keeps en and kn locale keys in sync', () => {
    const keys = (o: object, p = ''): string[] =>
      Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v as object, `${p}${k}.`) : [`${p}${k}`]));
    expect(keys(deliveryLocales.kn).sort()).toEqual(keys(deliveryLocales.en).sort());
  });
});
