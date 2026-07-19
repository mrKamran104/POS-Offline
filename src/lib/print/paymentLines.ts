import { Invoice } from '@/types/pos';
import { escapeHtml, formatMoney } from './utils';

function paymentLabel(method?: string): string {
  switch (method) {
    case 'card':
      return 'Card';
    case 'credit':
      return 'Credit';
    case 'mixed':
      return 'Mixed';
    case 'cash':
    default:
      return 'Cash';
  }
}

/** Rows for thermal / A4 payment section. */
export function buildPaymentDetailRows(
  invoice: Invoice,
  currencySymbol: string
): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  const method = invoice.paymentMethod || 'cash';
  rows.push({ label: 'Payment', value: paymentLabel(method) });

  if (method === 'mixed') {
    if ((invoice.cashAmount ?? 0) > 0) {
      rows.push({ label: 'Cash', value: formatMoney(invoice.cashAmount!, currencySymbol) });
    }
    if ((invoice.cardAmount ?? 0) > 0) {
      rows.push({ label: 'Card', value: formatMoney(invoice.cardAmount!, currencySymbol) });
    }
    if ((invoice.creditAmount ?? 0) > 0) {
      rows.push({ label: 'Credit', value: formatMoney(invoice.creditAmount!, currencySymbol) });
    }
  } else if (method === 'cash' && (invoice.cashAmount ?? 0) > invoice.total) {
    rows.push({ label: 'Cash tendered', value: formatMoney(invoice.cashAmount!, currencySymbol) });
    const change = (invoice.cashAmount ?? 0) - invoice.total;
    if (change > 0.001) {
      rows.push({ label: 'Change', value: formatMoney(change, currencySymbol) });
    }
  } else if (method === 'credit' && (invoice.creditAmount ?? 0) > 0) {
    rows.push({ label: 'On credit', value: formatMoney(invoice.creditAmount!, currencySymbol) });
  } else if (method === 'card' && (invoice.cardAmount ?? 0) > 0) {
    rows.push({ label: 'Card paid', value: formatMoney(invoice.cardAmount!, currencySymbol) });
  }

  return rows;
}

export function paymentRowsHtml(
  invoice: Invoice,
  currencySymbol: string,
  mode: 'thermal' | 'a4'
): string {
  const rows = buildPaymentDetailRows(invoice, currencySymbol);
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
