import { openPrintDocument, wrapPrintDocument, escapeHtml, formatMoney as fmt, multilineHtml } from './utils';
import { A4_BASE_CSS } from './styles';
import { a4FooterPromoMetaHtml } from './brandingFooter';
import type { DayCloseSummary } from '@/types/pos';
import { buildPrintFileTitle, PRINT_FILE_STEMS, titleFromPrintHtml } from './printFileTitle';
import { DEFAULT_TIMEZONE } from '@/lib/shopLocale';
import { getEditionShopFallback } from '@/lib/branding';

function money(n: number, symbol: string) {
  return fmt(n, symbol || 'Rs');
}

function row(label: string, value: string, strong = false) {
  return `<tr>
    <td class="kv-label${strong ? ' strong' : ''}">${escapeHtml(label)}</td>
    <td class="kv-value${strong ? ' strong' : ''}">${escapeHtml(value)}</td>
  </tr>`;
}

function sectionTitle(title: string) {
  return `<h2>${escapeHtml(title)}</h2>`;
}

function kvTable(rowsHtml: string) {
  return `<table class="kv"><tbody>${rowsHtml}</tbody></table>`;
}

const DAY_CLOSE_CSS = `
  ${A4_BASE_CSS}
  .header {
    padding-bottom: 12px;
    border-bottom: 2px solid #111;
    margin-bottom: 14px;
  }
  .header-top {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    flex-wrap: nowrap;
  }
  .header-brand {
    display: flex;
    align-items: stretch;
    gap: 10px;
    min-width: 0;
    flex: 1;
  }
  .logo-slot {
    position: relative;
    flex: 0 0 64px;
    width: 64px;
    align-self: stretch;
    min-height: 1px;
  }
  .logo-slot .logo {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    max-height: none;
    max-width: none;
    object-fit: contain;
    object-position: center center;
    display: block;
  }
  .header-copy { min-width: 0; }
  .header-right {
    flex-shrink: 0;
    text-align: right;
  }
  .header h1 {
    font-size: 16px;
    font-weight: 700;
    margin: 0;
    line-height: 1.2;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  .header .meta {
    font-size: 11px;
    color: #555;
    line-height: 1.35;
    margin-top: 2px;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  .report-title { font-size: 15px; font-weight: 700; letter-spacing: 0.3px; }
  .report-date { font-size: 11px; color: #555; margin-top: 3px; }
  .badge {
    display: inline-block;
    margin-top: 6px;
    padding: 2px 8px;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    border: 1px solid #111;
    border-radius: 3px;
  }
  .badge.open { color: #555; border-color: #999; }
  .closed-by { font-size: 11px; color: #666; text-align: right; margin-top: 4px; }
  .kpi {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 16px;
  }
  .kpi td {
    width: 25%;
    padding: 10px 10px;
    border: 1px solid #ddd;
    vertical-align: top;
  }
  .kpi .label {
    font-size: 10px;
    color: #666;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    display: block;
    margin-bottom: 3px;
  }
  .kpi .value {
    font-size: 15px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .kpi .value.warn { color: #b45309; }
  .kpi .value.bad { color: #b91c1c; }
  .kpi .value.ok { color: #15803d; }
  h2 {
    font-size: 12px;
    font-weight: 700;
    margin: 14px 0 6px;
    padding-bottom: 3px;
    border-bottom: 1px solid #ccc;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #444;
  }
  table.kv {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 4px;
    font-size: 12px;
  }
  table.kv td {
    padding: 5px 6px;
    border-bottom: 1px solid #eee;
  }
  table.kv td.kv-label { width: 62%; }
  table.kv td.kv-value {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  table.kv td.strong { font-weight: 700; }
  .drawer {
    margin-top: 16px;
    padding: 12px 14px;
    border: 2px solid #111;
    border-radius: 4px;
    background: #fafafa;
  }
  .drawer h2 {
    margin-top: 0;
    border-bottom-color: #111;
    color: #111;
  }
  .drawer table.kv td { border-bottom-color: #e5e5e5; }
  .notes {
    margin-top: 12px;
    font-size: 11px;
    line-height: 1.45;
  }
  .footnote {
    margin-top: 10px;
    font-size: 10px;
    color: #666;
    line-height: 1.4;
  }
  .empty-pay {
    font-size: 12px;
    color: #888;
    padding: 4px 6px 8px;
  }
`;

export type DayCloseReportOpts = {
  businessDate: string;
  shopName?: string;
  address?: string;
  phone?: string;
  logoUrl?: string | null;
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
  /** When false, hide credit sales / credit-collection lines (Customer Master off). */
  enableCustomers?: boolean;
  /** When false, hide purchase stock-in lines. */
  enablePurchases?: boolean;
  /** When false, hide supplier payment lines. */
  enableSuppliers?: boolean;
};

/** Build A4 HTML for Day Close daily sheet (preview or print). */
export function buildDayCloseReportHtml(opts: DayCloseReportOpts): string {
  const {
    businessDate,
    shopName = getEditionShopFallback(),
    address,
    phone,
    logoUrl,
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
    enableCustomers = true,
    enablePurchases = true,
    enableSuppliers = true,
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
  const varianceClass =
    cashDifference == null
      ? ''
      : cashDifference === 0
        ? ' ok'
        : cashDifference > 0
          ? ' warn'
          : ' bad';

  const paymentRows: { label: string; amount: number }[] = [
    { label: 'Cash', amount: pay.cash || 0 },
    { label: 'Card', amount: pay.card || 0 },
    { label: 'Bank', amount: pay.bank || 0 },
    { label: 'Cheque', amount: pay.cheque || 0 },
    { label: 'JazzCash', amount: pay.jazzcash || 0 },
    { label: 'EasyPaisa', amount: pay.easypaisa || 0 },
    ...(enableCustomers ? [{ label: 'Credit', amount: pay.credit || 0 }] : []),
  ].filter((p) => p.amount > 0.001);

  const paymentHtml =
    paymentRows.length || (pay.mixed || 0) > 0.001
      ? kvTable(
          [
            ...paymentRows.map((p) => row(p.label, money(p.amount, currency))),
            (pay.mixed || 0) > 0.001
              ? row('Mixed bills (gross)', money(pay.mixed || 0, currency))
              : '',
          ].join('')
        )
      : `<p class="empty-pay">No tendered payments for this day</p>`;

  const addressBlock = [address?.trim(), phone?.trim() ? `Tel: ${phone.trim()}` : '']
    .filter(Boolean)
    .join('\n');

  const body = `
    <div class="page">
      <div class="header">
        <div class="header-top">
          <div class="header-brand">
            ${logoUrl ? `<div class="logo-slot"><img class="logo" src="${escapeHtml(logoUrl)}" alt="" /></div>` : ''}
            <div class="header-copy">
              <h1>${escapeHtml(shopName)}</h1>
              ${addressBlock ? `<div class="meta">${multilineHtml(addressBlock)}</div>` : ''}
            </div>
          </div>
          <div class="header-right">
            <div class="report-title">Daily Sheet / Z-Report</div>
            <div class="report-date">Business date ${escapeHtml(businessDate)}</div>
            <div>
              <span class="badge${isClosed ? '' : ' open'}">${isClosed ? 'Closed' : 'Open'}</span>
            </div>
            ${closedBy ? `<div class="closed-by">Closed by ${escapeHtml(closedBy)}</div>` : ''}
          </div>
        </div>
      </div>

      <table class="kpi">
        <tr>
          <td>
            <span class="label">Gross sales</span>
            <span class="value">${escapeHtml(money(summary.salesTotal || 0, currency))}</span>
          </td>
          <td>
            <span class="label">Bills</span>
            <span class="value">${escapeHtml(String(summary.invoiceCount || 0))}</span>
          </td>
          <td>
            <span class="label">Expected cash</span>
            <span class="value">${escapeHtml(money(expectedCash, currency))}</span>
          </td>
          <td>
            <span class="label">${escapeHtml(varianceTitle)}</span>
            <span class="value${varianceClass}">${escapeHtml(diffLabel)}</span>
          </td>
        </tr>
      </table>

      ${sectionTitle('Sales')}
      ${kvTable(
        [
          row('Gross sales', money(summary.salesTotal || 0, currency), true),
          row('Discounts given', money(summary.discountsTotal || 0, currency)),
          row('Bills', String(summary.invoiceCount || 0)),
          includeProfit ? row('Gross profit', money(summary.profitTotal || 0, currency)) : '',
          row('Returns', money(summary.returnsTotal || 0, currency)),
          row('Return slips', String(summary.returnsCount || 0)),
        ].join('')
      )}

      ${sectionTitle('Payment mix (allocated)')}
      ${paymentHtml}

      ${sectionTitle('Other movements')}
      ${kvTable(
        [
          ...(enablePurchases
            ? [
                row('Purchases / stock-in', money(summary.purchasesTotal || 0, currency)),
                row('Purchase bills', String(summary.purchasesCount || 0)),
              ]
            : []),
          ...(enableCustomers
            ? [
                row('Credit collected (all)', money(summary.creditCollected || 0, currency)),
                row('Credit collected (cash)', money(summary.creditCashCollected || 0, currency)),
                row('Credit receipts', String(summary.creditPaymentsCount || 0)),
              ]
            : []),
          row('Returns cash out', money(summary.returnsCashTotal || 0, currency)),
          ...(enableSuppliers || enablePurchases
            ? [
                row(
                  enableSuppliers && enablePurchases
                    ? 'Supplier cash out'
                    : enableSuppliers
                      ? 'Supplier cash out'
                      : 'Purchase cash paid',
                  money(
                    (enableSuppliers ? summary.supplierCashPaid || 0 : 0) +
                      (enablePurchases ? summary.purchaseCashPaid || 0 : 0),
                    currency
                  )
                ),
              ]
            : []),
          ...(enableSuppliers
            ? [row('Supplier payments', String(summary.supplierPaymentsCount || 0))]
            : []),
          row('Expenses', money(summary.expensesTotal || 0, currency)),
          row('Cash expenses', money(summary.cashExpenses || 0, currency)),
          row('Expense entries', String(summary.expensesCount || 0)),
        ].join('')
      )}

      <div class="drawer">
        ${sectionTitle('Cash drawer')}
        ${kvTable(
          [
            row('Opening cash', money(openingCash, currency)),
            row('Estimated cash movement', money(summary.estimatedCash || 0, currency)),
            row('Expected in drawer', money(expectedCash, currency)),
            row(
              'Closing cash (counted)',
              closingCash == null || !Number.isFinite(closingCash)
                ? '—'
                : money(closingCash, currency),
              true
            ),
            row(varianceTitle, diffLabel, true),
          ].join('')
        )}
      </div>

      ${
        notes
          ? `<p class="notes"><strong>Notes:</strong> ${escapeHtml(notes)}</p>`
          : ''
      }
      <p class="footnote">
        Drawer = cash sales${
          enableCustomers ? ' + cash credit collect' : ''
        } − cash-portion returns − cash expenses${
          enableSuppliers || enablePurchases ? ' − supplier/purchase cash' : ''
        }.
        Mixed bill gross is info only. Printed ${escapeHtml(new Date().toLocaleString())}.
      </p>
      ${a4FooterPromoMetaHtml()}
    </div>
  `;

  return wrapPrintDocument(
    buildPrintFileTitle(PRINT_FILE_STEMS.dayCloseReport, {
      timezone: DEFAULT_TIMEZONE,
    }),
    body,
    DAY_CLOSE_CSS
  );
}

/** Print daily sheet / Z-report for Day Close. Prefer preview via buildDayCloseReportHtml in UI. */
export function printDayCloseReport(opts: DayCloseReportOpts) {
  const html = buildDayCloseReportHtml(opts);
  openPrintDocument(html, titleFromPrintHtml(html, PRINT_FILE_STEMS.dayCloseReport));
}
