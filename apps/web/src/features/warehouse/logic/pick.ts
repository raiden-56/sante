/**
 * Pure picking logic (no React, no network) – unit-tested in __tests__/pick.test.ts.
 * A picker scans items; each scan increments the picked count of the matching order line.
 */

export interface PickableLine {
  id: string;
  quantity: number;
  sku: string;
  barcode: string | null;
  isUnavailable: boolean;
}

export type PickError =
  | { kind: 'WRONG_ITEM'; code: string }
  | { kind: 'OVER_PICK'; code: string; lineId: string }
  | { kind: 'UNAVAILABLE'; code: string; lineId: string };

export interface PickState {
  lines: PickableLine[];
  picked: Record<string, number>;
  error: PickError | null;
  lastLineId: string | null;
  /** Increments on every successful scan so the UI can flash the line. */
  scanSeq: number;
}

export type PickAction =
  | { type: 'SCAN'; code: string }
  | { type: 'INC'; lineId: string }
  | { type: 'DEC'; lineId: string }
  | { type: 'SET_LINES'; lines: PickableLine[] }
  | { type: 'LOAD'; picked: Record<string, number> }
  | { type: 'CLEAR_ERROR' }
  | { type: 'RESET' };

export function initialPickState(lines: PickableLine[], picked: Record<string, number> = {}): PickState {
  return { lines, picked: clampPicked(lines, picked), error: null, lastLineId: null, scanSeq: 0 };
}

const norm = (s: string) => s.trim().toLowerCase();

/** All lines whose barcode or SKU equals the scanned code (barcode exact, SKU case-insensitive). */
export function matchingLines<T extends PickableLine>(lines: T[], code: string): T[] {
  const c = code.trim();
  if (!c) return [];
  return lines.filter((l) => (l.barcode && l.barcode.trim() === c) || norm(l.sku) === norm(c));
}

/**
 * The line a scan should count against: an available line that still needs units, else the first match
 * (so the error message can name it). Undefined when the code is not on the order at all.
 */
export function matchLine<T extends PickableLine>(lines: T[], code: string, picked: Record<string, number>): T | undefined {
  const matches = matchingLines(lines, code);
  return matches.find((l) => !l.isUnavailable && (picked[l.id] ?? 0) < l.quantity) ?? matches.find((l) => !l.isUnavailable) ?? matches[0];
}

function clampPicked(lines: PickableLine[], picked: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lines) {
    const p = Math.max(0, Math.min(l.quantity, Math.floor(picked[l.id] ?? 0)));
    if (p > 0 && !l.isUnavailable) out[l.id] = p;
  }
  return out;
}

export function pickReducer(state: PickState, action: PickAction): PickState {
  switch (action.type) {
    case 'SCAN': {
      const line = matchLine(state.lines, action.code, state.picked);
      if (!line) return { ...state, error: { kind: 'WRONG_ITEM', code: action.code.trim() }, lastLineId: null };
      if (line.isUnavailable) return { ...state, error: { kind: 'UNAVAILABLE', code: action.code.trim(), lineId: line.id }, lastLineId: line.id };
      const current = state.picked[line.id] ?? 0;
      if (current >= line.quantity) return { ...state, error: { kind: 'OVER_PICK', code: action.code.trim(), lineId: line.id }, lastLineId: line.id };
      return { ...state, picked: { ...state.picked, [line.id]: current + 1 }, error: null, lastLineId: line.id, scanSeq: state.scanSeq + 1 };
    }
    case 'INC': {
      const line = state.lines.find((l) => l.id === action.lineId);
      if (!line || line.isUnavailable) return state;
      const current = state.picked[line.id] ?? 0;
      if (current >= line.quantity) return { ...state, error: { kind: 'OVER_PICK', code: line.sku, lineId: line.id } };
      return { ...state, picked: { ...state.picked, [line.id]: current + 1 }, error: null, lastLineId: line.id };
    }
    case 'DEC': {
      const current = state.picked[action.lineId] ?? 0;
      if (current <= 0) return state;
      const picked = { ...state.picked, [action.lineId]: current - 1 };
      if (picked[action.lineId] === 0) delete picked[action.lineId];
      return { ...state, picked, error: null, lastLineId: action.lineId };
    }
    case 'SET_LINES':
      return { ...state, lines: action.lines, picked: clampPicked(action.lines, state.picked) };
    case 'LOAD':
      return { ...state, picked: clampPicked(state.lines, action.picked) };
    case 'CLEAR_ERROR':
      return { ...state, error: null };
    case 'RESET':
      return initialPickState(state.lines);
    default:
      return state;
  }
}

export interface PickProgress {
  pickedUnits: number;
  totalUnits: number;
  doneLines: number;
  availableLines: number;
  complete: boolean;
}

/** Unavailable lines are excluded; an order with no available line can never be "complete". */
export function pickProgress(lines: PickableLine[], picked: Record<string, number>): PickProgress {
  const available = lines.filter((l) => !l.isUnavailable);
  const totalUnits = available.reduce((s, l) => s + l.quantity, 0);
  const pickedUnits = available.reduce((s, l) => s + Math.min(l.quantity, picked[l.id] ?? 0), 0);
  const doneLines = available.filter((l) => (picked[l.id] ?? 0) >= l.quantity).length;
  return { pickedUnits, totalUnits, doneLines, availableLines: available.length, complete: available.length > 0 && doneLines === available.length };
}

export const isPickComplete = (lines: PickableLine[], picked: Record<string, number>) => pickProgress(lines, picked).complete;

/** Storage key for an order's pick progress (survives an accidental reload). */
export const pickStorageKey = (orderId: string) => `warehouse:pick:${orderId}`;
