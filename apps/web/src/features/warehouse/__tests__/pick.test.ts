import { describe, expect, it } from 'vitest';
import { initialPickState, isPickComplete, matchLine, matchingLines, pickProgress, pickReducer, type PickableLine } from '../logic/pick';

const lines: PickableLine[] = [
  { id: 'l1', quantity: 2, sku: 'TOOR-1KG', barcode: '8901000000011', isUnavailable: false },
  { id: 'l2', quantity: 1, sku: 'MILK-500', barcode: '8901000000028', isUnavailable: false },
  { id: 'l3', quantity: 3, sku: 'BREAD-400', barcode: null, isUnavailable: true },
];

describe('barcode matching', () => {
  it('matches barcode exactly and SKU case-insensitively', () => {
    expect(matchingLines(lines, '8901000000011').map((l) => l.id)).toEqual(['l1']);
    expect(matchingLines(lines, ' milk-500 ').map((l) => l.id)).toEqual(['l2']);
    expect(matchingLines(lines, '8901000000099')).toEqual([]);
    expect(matchingLines(lines, '   ')).toEqual([]);
  });

  it('prefers a line that still needs units when the same item appears twice', () => {
    const dup: PickableLine[] = [
      { id: 'a', quantity: 1, sku: 'X', barcode: '1', isUnavailable: false },
      { id: 'b', quantity: 2, sku: 'X', barcode: '1', isUnavailable: false },
    ];
    expect(matchLine(dup, '1', {})?.id).toBe('a');
    expect(matchLine(dup, '1', { a: 1 })?.id).toBe('b');
  });
});

describe('pickReducer', () => {
  it('increments the matching line on each scan', () => {
    let s = initialPickState(lines);
    s = pickReducer(s, { type: 'SCAN', code: '8901000000011' });
    s = pickReducer(s, { type: 'SCAN', code: 'toor-1kg' });
    expect(s.picked.l1).toBe(2);
    expect(s.error).toBeNull();
    expect(s.lastLineId).toBe('l1');
    expect(s.scanSeq).toBe(2);
  });

  it('caps at the ordered quantity and reports an over-pick', () => {
    let s = initialPickState(lines, { l2: 1 });
    s = pickReducer(s, { type: 'SCAN', code: 'MILK-500' });
    expect(s.picked.l2).toBe(1);
    expect(s.error).toEqual({ kind: 'OVER_PICK', code: 'MILK-500', lineId: 'l2' });
    s = pickReducer(s, { type: 'INC', lineId: 'l2' });
    expect(s.picked.l2).toBe(1);
  });

  it('flags a wrong item without changing counts', () => {
    const s = pickReducer(initialPickState(lines, { l1: 1 }), { type: 'SCAN', code: '0000' });
    expect(s.error).toEqual({ kind: 'WRONG_ITEM', code: '0000' });
    expect(s.picked).toEqual({ l1: 1 });
  });

  it('refuses to pick an unavailable line', () => {
    const s = pickReducer(initialPickState(lines), { type: 'SCAN', code: 'BREAD-400' });
    expect(s.error?.kind).toBe('UNAVAILABLE');
    expect(s.picked.l3).toBeUndefined();
  });

  it('decrements, clears errors and resets', () => {
    let s = initialPickState(lines, { l1: 2 });
    s = pickReducer(s, { type: 'SCAN', code: 'nope' });
    s = pickReducer(s, { type: 'DEC', lineId: 'l1' });
    expect(s.picked.l1).toBe(1);
    expect(s.error).toBeNull();
    s = pickReducer(s, { type: 'DEC', lineId: 'l1' });
    expect(s.picked.l1).toBeUndefined();
    s = pickReducer(pickReducer(s, { type: 'INC', lineId: 'l2' }), { type: 'RESET' });
    expect(s.picked).toEqual({});
  });

  it('clamps restored progress to the current lines and drops lines marked unavailable', () => {
    let s = initialPickState(lines, { l1: 9, l2: 1, ghost: 4 });
    expect(s.picked).toEqual({ l1: 2, l2: 1 });
    s = pickReducer(s, { type: 'SET_LINES', lines: lines.map((l) => (l.id === 'l2' ? { ...l, isUnavailable: true } : l)) });
    expect(s.picked).toEqual({ l1: 2 });
  });
});

describe('pick completion', () => {
  it('excludes unavailable lines from completion', () => {
    expect(isPickComplete(lines, { l1: 2 })).toBe(false);
    expect(isPickComplete(lines, { l1: 2, l2: 1 })).toBe(true);
    expect(pickProgress(lines, { l1: 2, l2: 1 })).toEqual({ pickedUnits: 3, totalUnits: 3, doneLines: 2, availableLines: 2, complete: true });
  });

  it('is never complete when every line is unavailable', () => {
    const none = lines.map((l) => ({ ...l, isUnavailable: true }));
    expect(isPickComplete(none, {})).toBe(false);
  });
});
