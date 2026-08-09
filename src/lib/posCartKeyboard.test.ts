import { describe, expect, it, vi } from 'vitest';
import { handlePosCartCellKeyDown } from '@/lib/posCartKeyboard';
import { applyQtyAdjustKey, qtyAdjustDirection } from '@/lib/qtyKeyboard';

function makeEvent(key: string, shiftKey = false) {
  return {
    key,
    shiftKey,
    preventDefault: vi.fn(),
  };
}

describe('qtyAdjustDirection / applyQtyAdjustKey', () => {
  it('maps + / − / numpad keys', () => {
    expect(qtyAdjustDirection({ key: '+' })).toBe(1);
    expect(qtyAdjustDirection({ key: '=' })).toBe(1);
    expect(qtyAdjustDirection({ key: 'Add' })).toBe(1);
    expect(qtyAdjustDirection({ key: 'a', code: 'NumpadAdd' })).toBe(1);
    expect(qtyAdjustDirection({ key: '-' })).toBe(-1);
    expect(qtyAdjustDirection({ key: '_' })).toBe(-1);
    expect(qtyAdjustDirection({ key: 'Subtract' })).toBe(-1);
    expect(qtyAdjustDirection({ key: 'a', code: 'NumpadSubtract' })).toBe(-1);
    expect(qtyAdjustDirection({ key: '5' })).toBe(0);
  });

  it('applies step with min/max', () => {
    const e = makeEvent('+');
    expect(applyQtyAdjustKey(e, 2, { step: 1, min: 1, max: 10 })).toBe(3);
    expect(e.preventDefault).toHaveBeenCalled();
    const e2 = makeEvent('-');
    expect(applyQtyAdjustKey(e2, 1, { step: 1, min: 1 })).toBe(1);
  });
});

describe('handlePosCartCellKeyDown', () => {
  it('Enter on Qty returns to search (Abuzar loop)', () => {
    const onLeaveGrid = vi.fn();
    const e = makeEvent('Enter');
    const handled = handlePosCartCellKeyDown(e, {
      lineKey: 'a',
      field: 'qty',
      lineKeys: ['a', 'b'],
      fields: ['qty', 'rate', 'disc'],
      setActiveLineId: vi.fn(),
      onLeaveGrid,
    });
    expect(handled).toBe(true);
    expect(onLeaveGrid).toHaveBeenCalled();
  });

  it('Tab from Qty moves to Rate (not search)', () => {
    const setActiveLineId = vi.fn();
    const onLeaveGrid = vi.fn();
    const e = makeEvent('Tab');
    handlePosCartCellKeyDown(e, {
      lineKey: 'a',
      field: 'qty',
      lineKeys: ['a', 'b'],
      fields: ['qty', 'rate', 'disc'],
      setActiveLineId,
      onLeaveGrid,
    });
    expect(setActiveLineId).toHaveBeenCalledWith('a');
    expect(onLeaveGrid).not.toHaveBeenCalled();
  });

  it('Enter on last Rate/Disc field leaves grid', () => {
    const onLeaveGrid = vi.fn();
    const e = makeEvent('Enter');
    handlePosCartCellKeyDown(e, {
      lineKey: 'b',
      field: 'disc',
      lineKeys: ['a', 'b'],
      fields: ['qty', 'rate', 'disc'],
      setActiveLineId: vi.fn(),
      onLeaveGrid,
    });
    expect(onLeaveGrid).toHaveBeenCalled();
  });

  it('Escape returns to search', () => {
    const onLeaveGrid = vi.fn();
    const e = makeEvent('Escape');
    handlePosCartCellKeyDown(e, {
      lineKey: 'a',
      field: 'qty',
      lineKeys: ['a'],
      fields: ['qty'],
      setActiveLineId: vi.fn(),
      onLeaveGrid,
    });
    expect(onLeaveGrid).toHaveBeenCalled();
  });
});
