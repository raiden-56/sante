import { useCallback, useEffect, useReducer, useRef } from 'react';
import { storage } from '@/shared/utils/storage';
import { initialPickState, pickProgress, pickReducer, pickStorageKey, type PickAction } from '../logic/pick';
import type { PickLine } from '../types';

/**
 * Pick progress for one order: reducer state + persistence (so a reload or a tab switch does not lose picks)
 * + haptic feedback on wrong scans.
 */
export function usePickSession(orderId: string, lines: PickLine[]) {
  const [state, dispatch] = useReducer(pickReducer, undefined, () => initialPickState(lines, storage.get<Record<string, number>>(pickStorageKey(orderId)) ?? {}));
  const loadedFor = useRef(orderId);

  // Different order opened in the same component instance.
  useEffect(() => {
    if (loadedFor.current === orderId) return;
    loadedFor.current = orderId;
    dispatch({ type: 'SET_LINES', lines });
    dispatch({ type: 'LOAD', picked: storage.get<Record<string, number>>(pickStorageKey(orderId)) ?? {} });
  }, [orderId, lines]);

  // Server changed the lines (e.g. an item was marked unavailable).
  const linesKey = lines.map((l) => `${l.id}:${l.quantity}:${l.isUnavailable ? 1 : 0}`).join('|');
  useEffect(() => {
    dispatch({ type: 'SET_LINES', lines });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linesKey]);

  useEffect(() => {
    storage.set(pickStorageKey(orderId), Object.keys(state.picked).length ? state.picked : null);
  }, [orderId, state.picked]);

  useEffect(() => {
    if (state.error) {
      try {
        navigator.vibrate?.(200);
      } catch {
        /* vibration unsupported */
      }
    }
  }, [state.error]);

  const act = useCallback((a: PickAction) => dispatch(a), []);
  const clear = useCallback(() => storage.set(pickStorageKey(orderId), null), [orderId]);

  return { state, dispatch: act, progress: pickProgress(state.lines, state.picked), clear };
}
