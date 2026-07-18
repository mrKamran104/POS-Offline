import type { Invoice, PaymentMethod } from '@/types/pos';

export type PaymentSplit = {
  cash: number;
  card: number;
  credit: number;
};

/** Resolve cash/card/credit portions (legacy-safe). */
export function getInvoicePaymentSplit(inv: Pick<
  Invoice,
  'total' | 'paymentMethod' | 'cashAmount' | 'cardAmount' | 'creditAmount'
>): PaymentSplit {
  const total = Number(inv.total) || 0;
  let cash = Number(inv.cashAmount) || 0;
  let card = Number(inv.cardAmount) || 0;
  let credit = Number(inv.creditAmount) || 0;
  if (cash + card + credit <= 0 && total > 0) {
    const method: PaymentMethod = inv.paymentMethod || 'cash';
    if (method === 'card') card = total;
    else if (method === 'credit') credit = total;
    else cash = total;
  }
  return { cash, card, credit };
}

export function formatPaymentSplitLabel(
  inv: Pick<Invoice, 'paymentMethod' | 'cashAmount' | 'cardAmount' | 'creditAmount' | 'total'>,
  formatMoney: (n: number) => string
): string {
  const method = inv.paymentMethod || 'cash';
  if (method !== 'mixed') {
    return method.charAt(0).toUpperCase() + method.slice(1);
  }
  const s = getInvoicePaymentSplit(inv);
  const parts: string[] = [];
  if (s.cash > 0) parts.push(`Cash ${formatMoney(s.cash)}`);
  if (s.card > 0) parts.push(`Card ${formatMoney(s.card)}`);
  if (s.credit > 0) parts.push(`Credit ${formatMoney(s.credit)}`);
  return parts.length ? `Mixed · ${parts.join(' + ')}` : 'Mixed';
}
