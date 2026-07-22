import { openPrintDocument, wrapPrintDocument, escapeHtml, formatMoney as fmt } from './utils';
import { A4_BASE_CSS } from './styles';
import { dualPrintFooterHtml } from './brandingFooter';
import type { DayCloseSummary } from '@/types/pos';

function money(n: number, symbol: string) {
  return fmt(n, symbol || 'Rs');
}

function row(label: string, value: string, strong = false) {
  return `<tr>
    <td style="padding:5px 8px;border-bottom:1px solid #eee;font-size:12px${strong ? ';font-weight:700' : ''}">${escapeHtml(label)}</td>
    <td style="padding:5px 8px;border-bottom:1px solid #eee;font-size:12px;text-align:right;font-variant-numeric:tabular-nums${strong ? ';font-weight:700' : ''}">${escapeHtml(value)}</td>
  </tr>`;
}

function section(title: string) {
  return `<tr><td colspan="2" style="padding:10px 8px 4px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#555;border-bottom:1px solid #ccc">${escapeHtml(title)}</td></tr>`;
}

export type DayCloseReportOpts = {
  businessDate: string;
  shopName?: string;
  /** Currency symbol for amounts (e.g. Rs) */
  currency: string;
  summary: DayCloseSummary;
  openingCash: number;
  closingCash: number | null;
  expectedCash: number;
  cashDifference: number | null;
  isClosed: boolean;
  notes?: string;
  closedBy?: string;
  includeProfit?: boolean;
};

/** Build A4 HTML for Day Close daily sheet (preview or print). */
export function buildDayCloseReportHtml(opts: DayCloseReportOpts): string {
  const {
    businessDate,
    shopName = 'Payilo POS',
    currency = 'Rs',
    summary,
    openingCash,
    closingCash,
    expectedCash,
    cashDifference,
    isClosed,
    notes,
    closedBy,
    includeProfit = false,
  } = opts;

  const pay = summary.byPayment || {
    cash: 0,
    card: 0,
    credit: 0,
    bank: 0,
    cheque: 0,
    jazzcash: 0,
    easypaisa: 0,
    mixed: 0,
  };
  const diffLabel =
    cashDifference == null
      ? '—'
      : `${cashDifference >= 0 ? '+' : ''}${money(cashDifference, currency)}`;
  const varianceTitle =
    cashDifference == null
      ? 'Difference'
      : cashDifference === 0
        ? 'Balanced'
        : cashDifference > 0
          ? 'Over'
          : 'Short';

  const body = `
    <div style="margin-bottom:14px">
      <div style="font-size:18px;font-weight:700">${escapeHtml(shopName)}</div>
      <div style="font-size:15px;font-weight:600;margin-top:4px">Daily Sheet / Z-Report</div>
      <div style="font-size:11px;color:#555;margin-top:2px">
        Business date ${escapeHtml(businessDate)} · ${isClosed ? 'CLOSED' : 'Open'}
        ${closedBy ? ` · Closed by ${escapeHtml(closedBy)}` : ''}
      </div>
    </div>

    <table style="width:100%;border-collapse:collapse;margin-bottom:8px">
      <tbody>
        ${section('Sales')}
        ${row('Gross sales', money(summary.salesTotal || 0, currency), true)}
        ${row('Discounts given', money(summary.discountsTotal || 0, currency))}
        ${row('Bills', String(summary.invoiceCount || 0))}
        ${includeProfit ? row('Gross profit', money(summary.profitTotal || 0, currency)) : ''}
        ${row('Returns', money(summary.returnsTotal || 0, currency))}
        ${row('Return slips', String(summary.returnsCount || 0))}

        ${section('Payment mix (allocated)')}
        ${row('Cash', money(pay.cash || 0, currency))}
        ${row('Card', money(pay.card || 0, currency))}
        ${row('Bank', money(pay.bank || 0, currency))}
        ${row('Cheque', money(pay.cheque || 0, currency))}
        ${row('JazzCash', money(pay.jazzcash || 0, currency))}
        ${row('EasyPaisa', money(pay.easypaisa || 0, currency))}
        ${row('Credit', money(pay.credit || 0, currency))}
        ${(pay.mixed || 0) > 0 ? row('Mixed bills (gross)', money(pay.mixed || 0, currency)) : ''}

        ${section('Other movements')}
        ${row('Purchases / stock-in', money(summary.purchasesTotal || 0, currency))}
        ${row('Purchase bills', String(summary.purchasesCount || 0))}
        ${row('Credit collected (all)', money(summary.creditCollected || 0, currency))}
        ${row('Credit collected (cash)', money(summary.creditCashCollected || 0, currency))}
        ${row('Credit receipts', String(summary.creditPaymentsCount || 0))}
        ${row('Returns cash out', money(summary.returnsCashTotal || 0, currency))}
        ${row(
          'Supplier cash out',
          money((summary.supplierCashPaid || 0) + (summary.purchaseCashPaid || 0), currency)
        )}
        ${row('Supplier payments', String(summary.supplierPaymentsCount || 0))}
        ${row('Expenses', money(summary.expensesTotal || 0, currency))}
        ${row('Cash expenses', money(summary.cashExpenses || 0, currency))}
        ${row('Expense entries', String(summary.expensesCount || 0))}

        ${section('Cash drawer')}
        ${row('Estimated cash movement', money(summary.estimatedCash || 0, currency))}
        ${row('Opening cash', money(openingCash, currency))}
        ${row('Expected in drawer', money(expectedCash, currency))}
        ${row(
          'Closing cash (counted)',
          closingCash == null || !Number.isFinite(closingCash) ? '—' : money(closingCash, currency),
          true
        )}
        ${row(varianceTitle, diffLabel, true)}
      </tbody>
    </table>

    ${
      notes
        ? `<p style="margin-top:8px;font-size:11px"><strong>Notes:</strong> ${escapeHtml(notes)}</p>`
        : ''
    }
    <p style="margin-top:12px;font-size:10px;color:#666">
      Drawer = cash sales + cash credit collect − cash-portion returns − cash expenses − supplier/purchase cash.
      Mixed bill gross is info only — do not add to tenders. Printed ${escapeHtml(new Date().toLocaleString())}.
    </p>
    ${dualPrintFooterHtml()}
  `;

  return wrapPrintDocument(`Daily Sheet ${businessDate}`, body, A4_BASE_CSS);
}

/** Print daily sheet / Z-report for Day Close. Prefer preview via buildDayCloseReportHtml in UI. */
export function printDayCloseReport(opts: DayCloseReportOpts) {
  openPrintDocument(buildDayCloseReportHtml(opts), `Daily Sheet ${opts.businessDate}`);
}
