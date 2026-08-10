import { Invoice } from '@/types/pos';
import { paymentMethodLabel } from '@/lib/paymentSplit';
import { escapeHtml, formatMoney, formatPlainAmount } from './utils';

/** Rows for thermal / A4 payment section. */
export function buildPaymentDetailRows(
  invoice: Invoice,
  currencySymbol: string,
  plainAmount = false
): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  const method = invoice.paymentMethod || 'cash';
  rows.push({ label: 'Payment', value: paymentMethodLabel(method) });

  const fmt = (amount: number) =>
    plainAmount ? formatPlainAmount(amount) : formatMoney(amount, currencySymbol);

  const pushIf = (label: string, amount?: number) => {
    if ((amount ?? 0) > 0) {
      rows.push({ label, value: fmt(amount!) });
    }
  };

  if (method === 'mixed') {
    pushIf('Cash', invoice.cashAmount);
    pushIf('Card', invoice.cardAmount);
    pushIf('Bank', invoice.bankAmount);
    pushIf('Cheque', invoice.chequeAmount);
    pushIf('JazzCash', invoice.jazzcashAmount);
    pushIf('EasyPaisa', invoice.easypaisaAmount);
    pushIf('Credit', invoice.creditAmount);
  } else if (method === 'cash' && (invoice.cashAmount ?? 0) > invoice.total) {
    rows.push({ label: 'Cash tendered', value: fmt(invoice.cashAmount!) });
    const change = (invoice.cashAmount ?? 0) - invoice.total;
    if (change > 0.001) {
      rows.push({ label: 'Change', value: fmt(change) });
    }
  } else if (method === 'credit') {
    pushIf('On credit', invoice.creditAmount ?? invoice.total);
  } else if (method === 'card') {
    pushIf('Card paid', invoice.cardAmount ?? invoice.total);
  } else if (method === 'bank') {
    pushIf('Bank transfer', invoice.bankAmount ?? invoice.total);
  } else if (method === 'cheque') {
    pushIf('Cheque', invoice.chequeAmount ?? invoice.total);
  } else if (method === 'jazzcash') {
    pushIf('JazzCash', invoice.jazzcashAmount ?? invoice.total);
  } else if (method === 'easypaisa') {
    pushIf('EasyPaisa', invoice.easypaisaAmount ?? invoice.total);
  }

  return rows;
}

export function paymentRowsHtml(
  invoice: Invoice,
  currencySymbol: string,
  mode: 'thermal' | 'a4'
): string {
  const rows = buildPaymentDetailRows(invoice, currencySymbol, mode === 'thermal');
  if (mode === 'thermal') {
    return rows
      .map(
        (r) =>
          `<div class="row"><span>${escapeHtml(r.label)}</span><span class="val">${escapeHtml(r.value)}</span></div>`
      )
      .join('\n');
  }
  return rows.map((r) => `<p><strong>${escapeHtml(r.label)}:</strong> ${escapeHtml(r.value)}</p>`).join('\n');
}
