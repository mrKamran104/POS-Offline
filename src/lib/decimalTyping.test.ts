import { describe, expect, it } from 'vitest';
import {
  isIncompleteDecimal,
  parseDecimalTyping,
  roundDecimal,
  sanitizeDecimalTyping,
} from '@/lib/decimalTyping';

describe('decimalTyping', () => {
  it('keeps trailing dot while typing and caps at 2 fraction digits', () => {
    expect(sanitizeDecimalTyping('9.')).toBe('9.');
    expect(sanitizeDecimalTyping('9.08')).toBe('9.08');
    expect(sanitizeDecimalTyping('9.0.8')).toBe('9.08');
    expect(sanitizeDecimalTyping('9.081')).toBe('9.08');
    expect(sanitizeDecimalTyping('12.999')).toBe('12.99');
    expect(isIncompleteDecimal('9.')).toBe(true);
    expect(isIncompleteDecimal('9.08')).toBe(false);
    expect(parseDecimalTyping('9.')).toBeNull();
    expect(parseDecimalTyping('9.08')).toBe(9.08);
    expect(parseDecimalTyping('9.081')).toBe(9.08);
    expect(roundDecimal(9.081, 2)).toBe(9.08);
    expect(roundDecimal(1.234, 2)).toBe(1.23);
  });
});
