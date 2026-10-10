/**
 * Validate tender amounts against bill total (create + edit invoices).
 * Returns { ok, error?, cash, card, credit, bank, cheque, jazzcash, easypaisa }.
 */
export function resolveAndValidatePaymentSplit({
  paymentMethod,
  billTotal,
  cashAmount,
  cardAmount,
  creditAmount,
  bankAmount,
  chequeAmount,
  jazzcashAmount,
  easypaisaAmount,
  fallbackMethod = 'cash',
} = {}) {
  const allowedMethods = [
    'cash',
    'card',
    'credit',
    'bank',
    'cheque',
    'jazzcash',
    'easypaisa',
    'mixed',
  ];
  const method = allowedMethods.includes(paymentMethod) ? paymentMethod : fallbackMethod;
  const total = Math.max(0, Number(billTotal) || 0);

  let cash = Math.max(0, Number(cashAmount) || 0);
  let card = Math.max(0, Number(cardAmount) || 0);
  let credit = Math.max(0, Number(creditAmount) || 0);
  let bank = Math.max(0, Number(bankAmount) || 0);
  let cheque = Math.max(0, Number(chequeAmount) || 0);
  let jazzcash = Math.max(0, Number(jazzcashAmount) || 0);
  let easypaisa = Math.max(0, Number(easypaisaAmount) || 0);

  if (cash + card + credit + bank + cheque + jazzcash + easypaisa <= 0) {
    if (method === 'card') card = total;
    else if (method === 'credit') credit = total;
    else if (method === 'bank') bank = total;
    else if (method === 'cheque') cheque = total;
    else if (method === 'jazzcash') jazzcash = total;
    else if (method === 'easypaisa') easypaisa = total;
    else if (method === 'mixed') {
      return {
        ok: false,
        error: 'Mixed payment requires cash/card/credit (etc.) amounts that sum to the bill total',
      };
    } else cash = total;
  }

  const allocated =
    (method === 'cash' ? Math.min(cash, total) : cash) +
    card +
    credit +
    bank +
    cheque +
    jazzcash +
    easypaisa;

  if (method === 'cash') {
    if (cash + 0.001 < total) {
      return { ok: false, error: 'Cash received is less than bill total' };
    }
    const otherTenders = card + credit + bank + cheque + jazzcash + easypaisa;
    if (otherTenders > 0.001) {
      return {
        ok: false,
        error: 'Cash payment cannot include other tender amounts. Use Mixed payment.',
      };
    }
  } else if (Math.abs(allocated - total) > 0.02) {
    return {
      ok: false,
      error: `Payment split (${allocated.toFixed(2)}) must equal bill total (${total.toFixed(2)})`,
    };
  }

  return { ok: true, method, cash, card, credit, bank, cheque, jazzcash, easypaisa };
}
