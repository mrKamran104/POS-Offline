import type { Invoice, PaymentMethod } from '@/types/pos';

export const PAYMENT_METHOD_OPTIONS: { id: PaymentMethod; label: string }[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'card', label: 'Card' },
  { id: 'bank', label: 'Bank' },
  { id: 'cheque', label: 'Cheque' },
  { id: 'jazzcash', label: 'JazzCash' },
  { id: 'easypaisa', label: 'EasyPaisa' },
  { id: 'credit', label: 'Credit' },
];

export type PaymentSplit = {
  cash: number;
  card: number;
  credit: number;
  bank: number;
  cheque: number;
  jazzcash: number;
  easypaisa: number;
};

const EMPTY_SPLIT: PaymentSplit = {
  cash: 0,
  card: 0,
  credit: 0,
  bank: 0,
  cheque: 0,
  jazzcash: 0,
  easypaisa: 0,
};

export function paymentMethodLabel(method?: string | null): string {
  const m = method || 'cash';
  const hit = PAYMENT_METHOD_OPTIONS.find((o) => o.id === m);
  if (hit) return hit.label;
  if (m === 'mixed') return 'Mixed';
  return m.charAt(0).toUpperCase() + m.slice(1);
}

/** Resolve payment portions (legacy-safe). Cash tendered above total counts as bill total for reporting. */
export function getInvoicePaymentSplit(
  inv: Pick<
    Invoice,
    | 'total'
    | 'paymentMethod'
    | 'cashAmount'
    | 'cardAmount'
    | 'creditAmount'
    | 'bankAmount'
    | 'chequeAmount'
    | 'jazzcashAmount'
    | 'easypaisaAmount'
  >
): PaymentSplit {
  const total = Number(inv.total) || 0;
  let cash = Number(inv.cashAmount) || 0;
  const card = Number(inv.cardAmount) || 0;
  const credit = Number(inv.creditAmount) || 0;
  const bank = Number(inv.bankAmount) || 0;
  const cheque = Number(inv.chequeAmount) || 0;
  const jazzcash = Number(inv.jazzcashAmount) || 0;
  const easypaisa = Number(inv.easypaisaAmount) || 0;

  const sum = cash + card + credit + bank + cheque + jazzcash + easypaisa;
  if (sum <= 0 && total > 0) {
    const method: PaymentMethod = inv.paymentMethod || 'cash';
    const next = { ...EMPTY_SPLIT };
    if (method === 'card') next.card = total;
    else if (method === 'credit') next.credit = total;
    else if (method === 'bank') next.bank = total;
    else if (method === 'cheque') next.cheque = total;
    else if (method === 'jazzcash') next.jazzcash = total;
    else if (method === 'easypaisa') next.easypaisa = total;
    else if (method === 'mixed') next.cash = total;
    else next.cash = total;
    return next;
  }

  // Pure cash with change: only bill total hits the till for day-close math
  if ((inv.paymentMethod || 'cash') === 'cash' && cash > total && total > 0) {
    cash = total;
  }

  return { cash, card, credit, bank, cheque, jazzcash, easypaisa };
}

export function formatPaymentSplitLabel(
  inv: Pick<
    Invoice,
    | 'paymentMethod'
    | 'cashAmount'
    | 'cardAmount'
    | 'creditAmount'
    | 'bankAmount'
    | 'chequeAmount'
    | 'jazzcashAmount'
    | 'easypaisaAmount'
    | 'total'
  >,
  formatMoney: (n: number) => string
): string {
  const method = inv.paymentMethod || 'cash';
  if (method !== 'mixed') {
    return paymentMethodLabel(method);
  }
  const s = getInvoicePaymentSplit(inv);
  const parts: string[] = [];
  if (s.cash > 0) parts.push(`Cash ${formatMoney(s.cash)}`);
  if (s.card > 0) parts.push(`Card ${formatMoney(s.card)}`);
  if (s.bank > 0) parts.push(`Bank ${formatMoney(s.bank)}`);
  if (s.cheque > 0) parts.push(`Cheque ${formatMoney(s.cheque)}`);
  if (s.jazzcash > 0) parts.push(`JazzCash ${formatMoney(s.jazzcash)}`);
  if (s.easypaisa > 0) parts.push(`EasyPaisa ${formatMoney(s.easypaisa)}`);
  if (s.credit > 0) parts.push(`Credit ${formatMoney(s.credit)}`);
  return parts.length ? `Mixed · ${parts.join(' + ')}` : 'Mixed';
}

/** Cash tendered vs bill total (for bill detail / receipts). */
export function cashReceivedAndChange(inv: {
  paymentMethod?: string;
  cashAmount?: number;
  total: number;
}): { received: number; change: number } | null {
  const method = inv.paymentMethod || 'cash';
  if (method !== 'cash') return null;
  const total = Math.max(0, Number(inv.total) || 0);
  const received = Math.max(0, Number(inv.cashAmount) || 0);
  if (received <= 0) return null;
  const change = Math.max(0, Math.round((received - total) * 100) / 100);
  return { received, change };
}

/** Drop Retail/Paid/Received/Change prefixes; keep cashier remarks only. */
export function stripSaleNoteMeta(notes?: string | null): string {
  if (!notes) return '';
  let s = notes.trim();
  s = s.replace(/^(Retail|Wholesale)\s*·\s*/i, '');
  s = s.replace(/^(Paid|Received):\s*[\d.]+(\s*·\s*Change:\s*-?[\d.]+)?(\s*·\s*)?/i, '');
  s = s.replace(/^Change:\s*-?[\d.]+(\s*·\s*)?/i, '');
  return s.trim();
}

/** Build amount fields for a single-tender sale (POS). */
export function buildSingleTenderAmounts(
  method: PaymentMethod,
  billTotal: number,
  cashTendered?: number
): {
  paymentMethod: PaymentMethod;
  cashAmount: number;
  cardAmount: number;
  creditAmount: number;
  bankAmount: number;
  chequeAmount: number;
  jazzcashAmount: number;
  easypaisaAmount: number;
} {
  const base = {
    paymentMethod: method,
    cashAmount: 0,
    cardAmount: 0,
    creditAmount: 0,
    bankAmount: 0,
    chequeAmount: 0,
    jazzcashAmount: 0,
    easypaisaAmount: 0,
  };
  const total = Math.max(0, billTotal);
  switch (method) {
    case 'card':
      return { ...base, cardAmount: total };
    case 'credit':
      return { ...base, creditAmount: total };
    case 'bank':
      return { ...base, bankAmount: total };
    case 'cheque':
      return { ...base, chequeAmount: total };
    case 'jazzcash':
      return { ...base, jazzcashAmount: total };
    case 'easypaisa':
      return { ...base, easypaisaAmount: total };
    case 'mixed':
      throw new Error('Mixed payment requires an explicit split UI — not available as a single tender');
    case 'cash':
    default:
      return {
        ...base,
        paymentMethod: 'cash',
        // Keep tendered for change display on receipts; reporting clamps to total
        cashAmount: Math.max(total, Number(cashTendered) || total),
      };
  }
}
