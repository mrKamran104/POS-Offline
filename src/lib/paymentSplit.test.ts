import { describe, expect, it } from 'vitest';
import {
  buildSingleTenderAmounts,
  getInvoicePaymentSplit,
  paymentMethodLabel,
} from '@/lib/paymentSplit';

describe('paymentSplit — labels', () => {
  it('maps known methods', () => {
    expect(paymentMethodLabel('cash')).toBe('Cash');
    expect(paymentMethodLabel('jazzcash')).toBe('JazzCash');
    expect(paymentMethodLabel('mixed')).toBe('Mixed');
  });
});

describe('paymentSplit — getInvoicePaymentSplit', () => {
  it('fills legacy invoices from paymentMethod when amounts empty', () => {
    expect(getInvoicePaymentSplit({ total: 500, paymentMethod: 'card' })).toEqual({
      cash: 0,
      card: 500,
      credit: 0,
      bank: 0,
      cheque: 0,
      jazzcash: 0,
      easypaisa: 0,
    });
  });

  it('clamps pure cash tendered-with-change to bill total', () => {
    expect(
      getInvoicePaymentSplit({
        total: 140,
        paymentMethod: 'cash',
        cashAmount: 200,
      })
    ).toMatchObject({ cash: 140 });
  });

  it('keeps explicit mixed split', () => {
    expect(
      getInvoicePaymentSplit({
        total: 300,
        paymentMethod: 'mixed',
        cashAmount: 100,
        cardAmount: 200,
      })
    ).toMatchObject({ cash: 100, card: 200 });
  });
});

describe('paymentSplit — buildSingleTenderAmounts', () => {
  it('builds card tender', () => {
    expect(buildSingleTenderAmounts('card', 250)).toMatchObject({
      paymentMethod: 'card',
      cardAmount: 250,
      cashAmount: 0,
    });
  });

  it('keeps cash tendered above total for change display', () => {
    expect(buildSingleTenderAmounts('cash', 140, 200)).toMatchObject({
      paymentMethod: 'cash',
      cashAmount: 200,
    });
  });

  it('rejects mixed as single tender', () => {
    expect(() => buildSingleTenderAmounts('mixed', 100)).toThrow(/Mixed/);
  });
});
