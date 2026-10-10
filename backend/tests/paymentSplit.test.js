import { describe, it, expect } from 'vitest';
import { resolveAndValidatePaymentSplit } from '../services/paymentSplit.js';

describe('resolveAndValidatePaymentSplit', () => {
  it('fills cash when no tenders sent', () => {
    const pay = resolveAndValidatePaymentSplit({
      paymentMethod: 'cash',
      billTotal: 250,
    });
    expect(pay.ok).toBe(true);
    expect(pay.cash).toBe(250);
    expect(pay.credit).toBe(0);
  });

  it('rejects mixed with empty tenders', () => {
    const pay = resolveAndValidatePaymentSplit({
      paymentMethod: 'mixed',
      billTotal: 100,
    });
    expect(pay.ok).toBe(false);
    expect(pay.error).toMatch(/Mixed payment/i);
  });

  it('rejects cash that sneaks credit onto the bill', () => {
    const pay = resolveAndValidatePaymentSplit({
      paymentMethod: 'cash',
      billTotal: 100,
      cashAmount: 100,
      creditAmount: 50,
    });
    expect(pay.ok).toBe(false);
    expect(pay.error).toMatch(/Mixed payment/i);
  });

  it('rejects underpaid mixed split', () => {
    const pay = resolveAndValidatePaymentSplit({
      paymentMethod: 'mixed',
      billTotal: 100,
      cashAmount: 40,
      cardAmount: 40,
    });
    expect(pay.ok).toBe(false);
    expect(pay.error).toMatch(/must equal bill total/i);
  });

  it('accepts valid mixed split', () => {
    const pay = resolveAndValidatePaymentSplit({
      paymentMethod: 'mixed',
      billTotal: 100,
      cashAmount: 60,
      cardAmount: 40,
    });
    expect(pay.ok).toBe(true);
    expect(pay.cash + pay.card).toBe(100);
  });

  it('fills full bill as credit when method is credit and no tenders', () => {
    const pay = resolveAndValidatePaymentSplit({
      paymentMethod: 'credit',
      billTotal: 175.5,
    });
    expect(pay.ok).toBe(true);
    expect(pay.credit).toBe(175.5);
    expect(pay.cash).toBe(0);
  });

  it('accepts jazzcash + easypaisa mixed within tolerance', () => {
    const pay = resolveAndValidatePaymentSplit({
      paymentMethod: 'mixed',
      billTotal: 100,
      jazzcashAmount: 50.01,
      easypaisaAmount: 49.99,
    });
    expect(pay.ok).toBe(true);
    expect(pay.jazzcash + pay.easypaisa).toBeCloseTo(100, 2);
  });

  it('rejects cash received less than bill total', () => {
    const pay = resolveAndValidatePaymentSplit({
      paymentMethod: 'cash',
      billTotal: 100,
      cashAmount: 90,
    });
    expect(pay.ok).toBe(false);
    expect(pay.error).toMatch(/less than bill total/i);
  });
});

