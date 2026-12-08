import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LatLng } from '@santhe/shared';
import { errorCode, errorMessage } from '@/shared/api/baseApi';
import { usePostLocationMutation } from './api';
import { LOCATION_INTERVAL_MS, shouldSendLocation } from './utils';

/** Re-renders every `intervalMs` while mounted; returns the current time. */
export function useNow(intervalMs = 1000, active = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, active]);
  return now;
}

export type GeoState = 'off' | 'unsupported' | 'prompt' | 'requesting' | 'active' | 'denied' | 'unavailable';

/**
 * While `enabled` (rider online) watch the device position and share it with the server,
 * throttled to one POST /delivery/location per 15 s. A 15 s heartbeat resends the last fix
 * when the rider is standing still so the dispatcher still sees them as nearby.
 */
export function useRiderLocation(enabled: boolean) {
  const [postLocation] = usePostLocationMutation();
  const [state, setState] = useState<GeoState>('off');
  const [position, setPosition] = useState<LatLng | null>(null);
  const [lastSentAt, setLastSentAt] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef<LatLng | null>(null);
  const lastSent = useRef<number | null>(null);
  const inFlight = useRef(false);

  const send = useCallback(async () => {
    const p = latest.current;
    const now = Date.now();
    if (!p || inFlight.current || !shouldSendLocation(lastSent.current, now)) return;
    inFlight.current = true;
    lastSent.current = now;
    try {
      await postLocation(p).unwrap();
      setLastSentAt(now);
    } catch {
      /* the next tick retries; never block the rider on a location failure */
    } finally {
      inFlight.current = false;
    }
  }, [postLocation]);

  useEffect(() => {
    if (!enabled) {
      setState('off');
      return;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setState('unsupported');
      return;
    }
    let cancelled = false;
    setState('requesting');
    // Tell the rider up front if the browser is about to ask for permission.
    navigator.permissions
      ?.query({ name: 'geolocation' as PermissionName })
      .then((s) => {
        if (cancelled) return;
        if (s.state === 'prompt') setState((cur) => (cur === 'requesting' ? 'prompt' : cur));
        if (s.state === 'denied') setState('denied');
      })
      .catch(() => undefined);

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (cancelled) return;
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        latest.current = p;
        setPosition(p);
        setState('active');
        void send();
      },
      (err) => {
        if (cancelled) return;
        setState(err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable');
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
    const heartbeat = setInterval(() => void send(), LOCATION_INTERVAL_MS);
    return () => {
      cancelled = true;
      navigator.geolocation.clearWatch(watchId);
      clearInterval(heartbeat);
    };
  }, [enabled, send, attempt]);

  return { state, position, lastSentAt, retry: () => setAttempt((a) => a + 1) };
}

/** Translates known API error codes into the rider's language; falls back to the server message. */
export function useDeliveryError() {
  const { t, i18n } = useTranslation('delivery');
  return useCallback(
    (err: unknown): string => {
      const code = errorCode(err);
      if (code && i18n.exists(`delivery:errors.${code}`)) return t(`errors.${code}`);
      const status = (err as { status?: unknown } | undefined)?.status;
      if (status === 'FETCH_ERROR') return t('errors.offline');
      if (status === 403) return t('errors.FORBIDDEN');
      return errorMessage(err, t('errors.generic'));
    },
    [t, i18n],
  );
}

/** Locale-aware date/time formatting for the rider screens. */
export function useFormatDate() {
  const { i18n } = useTranslation();
  const locale = i18n.language === 'kn' ? 'kn-IN' : 'en-IN';
  return useCallback(
    (iso: string | null | undefined, style: 'time' | 'date' | 'datetime' = 'datetime') => {
      if (!iso) return '';
      const d = new Date(iso);
      const opts: Intl.DateTimeFormatOptions =
        style === 'time'
          ? { hour: 'numeric', minute: '2-digit' }
          : style === 'date'
            ? { day: 'numeric', month: 'short' }
            : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' };
      return new Intl.DateTimeFormat(locale, opts).format(d);
    },
    [locale],
  );
}
