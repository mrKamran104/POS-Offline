import { wrapPrintDocument, escapeHtml, formatPlainAmount, multilineHtml } from './utils';
import { A4_BASE_CSS } from './styles';
import { a4FooterPromoMetaHtml } from './brandingFooter';
import type { DayCloseSummary } from '@/types/pos';
import { buildPrintFileTitle, PRINT_FILE_STEMS } from './printFileTitle';
import { DEFAULT_TIMEZONE } from '@/lib/shopLocale';
import { getEditionShopFallback } from '@/lib/branding';

function money(n: number) {
  return formatPlainAmount(n);
}

function formatDayKey(key: string | undefined) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || '').slice(0, 10));
  if (!m) return key || '—';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[Number(m[2]) - 1];
  return month ? `${m[3]}-${month}-${m[1]}` : key || '—';
}

function row(
  label: string,
  value: string,
  strong = false,
  tone?: 'in' | 'out' | 'ok' | 'warn' | 'bad',
  trClass?: string
) {
  const toneClass = tone ? ` ${tone}` : '';
  const tr = trClass ? ` class="${trClass}"` : '';
  return `<tr${tr}>
    <td class="kv-label${strong ? ' strong' : ''}">${escapeHtml(label)}</td>
    <td class="kv-value${strong ? ' strong' : ''}${toneClass}">${escapeHtml(value)}</td>
  </tr>`;
}

function sectionTitle(title: string, hint?: string) {
  const extra = hint ? `<span class="h-hint">${escapeHtml(hint)}</span>` : '';
  return `<h2>${escapeHtml(title)}${extra}</h2>`;
}

function kvTable(rowsHtml: string, extraClass = '') {
  return `<table class="kv${extraClass ? ` ${extraClass}` : ''}"><tbody>${rowsHtml}</tbody></table>`;
}

function kpiCell(label: string, value: string, sub?: string, tone?: 'ok' | 'warn' | 'bad') {
  const toneClass = tone ? ` ${tone}` : '';
  const subHtml = sub ? `<span class="sub">${escapeHtml(sub)}</span>` : '';
  return `<td>
    <span class="label">${escapeHtml(label)}</span>
    <span class="value${toneClass}">${escapeHtml(value)}</span>
    ${subHtml}
  </td>`;
}

function plus(n: number) {
  return `+${money(n)}`;
}

function minus(n: number) {
  return `−${money(Math.abs(n))}`;
}

const DAY_CLOSE_CSS = `
  ${A4_BASE_CSS}
  .header {
    padding-bottom: 10px;
    border-bottom: 2px solid #111;
    margin-bottom: 12px;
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
  .report-meta {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 3px;
  }
  .report-date { font-size: 11px; color: #555; }
  .badge {
    display: inline-block;
    padding: 1px 6px;
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    border: 1px solid #111;
    border-radius: 3px;
    line-height: 1.3;
  }
  .badge.open { color: #555; border-color: #999; }
  .closed-by { font-size: 11px; color: #666; text-align: right; margin-top: 4px; }
  .kpi {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 14px;
  }
  .kpi td {
    width: 25%;
    padding: 8px 10px;
    border: 1px solid #ddd;
    vertical-align: top;
  }
  .kpi .label {
    font-size: 10px;
    color: #666;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    display: block;
    margin-bottom: 2px;
  }
  .kpi .value {
    font-size: 16px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    display: block;
  }
  .kpi .sub {
    display: block;
    margin-top: 2px;
    font-size: 10px;
    color: #777;
  }
  .kpi .value.warn { color: #b45309; }
  .kpi .value.bad { color: #b91c1c; }
  .kpi .value.ok { color: #15803d; }
  .layout {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 12px;
  }
  .layout > tbody > tr > td {
    vertical-align: top;
    width: 50%;
    padding: 0;
  }
  .layout > tbody > tr > td:first-child {
    padding-right: 14px;
  }
  h2 {
    font-size: 11px;
    font-weight: 700;
    margin: 0 0 6px;
    padding-bottom: 3px;
    border-bottom: 1px solid #ccc;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #444;
  }
  h2 .h-hint {
    font-weight: 600;
    text-transform: none;
    letter-spacing: 0;
    color: #888;
    margin-left: 8px;
  }
  .block + .block { margin-top: 14px; }
  table.kv {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  table.kv td {
    padding: 4px 0;
    border-bottom: 1px solid #eee;
  }
  table.kv tr:last-child td { border-bottom: none; }
  table.kv td.kv-label { width: 62%; }
  table.kv td.kv-value {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  table.kv td.strong { font-weight: 700; }
  table.kv td.in { color: #15803d; }
  table.kv td.out { color: #b91c1c; }
  table.kv td.ok { color: #15803d; }
  table.kv td.warn { color: #b45309; }
  table.kv td.bad { color: #b91c1c; }
  table.kv tr.rule td {
    border-top: 1px solid #111;
    padding-top: 6px;
  }
  .drawer {
    padding: 10px 12px 8px;
    border: 2px solid #111;
    border-radius: 4px;
    background: #fafafa;
    page-break-inside: avoid;
  }
  .drawer h2 {
    margin-top: 0;
    border-bottom-color: #111;
    color: #111;
  }
  .drawer table.kv td { border-bottom-color: #e5e5e5; }
  .side { font-size: 10px; color: #888; margin: 6px 0 0; line-height: 1.35; }
  .notes {
    margin-top: 12px;
    font-size: 11px;
    line-height: 1.45;
    padding: 8px 10px;
    border: 1px solid #ddd;
    background: #fafafa;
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
    padding: 2px 0 4px;
  }
  .mini {
    width: 100%;
    border-collapse: collapse;
    margin-top: 4px;
  }
  .mini td {
    padding: 7px 8px;
    border: 1px solid #ddd;
    vertical-align: top;
  }
  .mini .label {
    font-size: 10px;
    color: #666;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    display: block;
    margin-bottom: 2px;
  }
  .mini .value {
    font-size: 13px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    display: block;
  }
  .mini .sub {
    display: block;
    margin-top: 1px;
    font-size: 10px;
    color: #777;
  }
`;

export type DayCloseReportOpts = {
  businessDate: string;
  shopName?: string;
  address?: string;
  phone?: string;
  email?: string;
  logoUrl?: string | null;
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
    email,
    logoUrl,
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
      : `${cashDifference >= 0 ? '+' : ''}${money(cashDifference)}`;
  const varianceTitle =
    cashDifference == null
      ? 'Variance'
      : Math.abs(cashDifference) < 0.005
        ? 'Balanced'
        : cashDifference > 0
          ? 'Over'
          : 'Short';
  const varianceTone: 'ok' | 'warn' | 'bad' | undefined =
    cashDifference == null
      ? undefined
      : Math.abs(cashDifference) < 0.005
        ? 'ok'
        : cashDifference > 0
          ? 'warn'
          : 'bad';

  const paymentRows: { label: string; amount: number }[] = [
    { label: 'Cash', amount: pay.cash || 0 },
    { label: 'Card', amount: pay.card || 0 },
    { label: 'Bank', amount: pay.bank || 0 },
    { label: 'Cheque', amount: pay.cheque || 0 },
    { label: 'JazzCash', amount: pay.jazzcash || 0 },
    { label: 'EasyPaisa', amount: pay.easypaisa || 0 },
    ...(enableCustomers ? [{ label: 'Credit', amount: pay.credit || 0 }] : []),
  ].filter((p) => p.amount > 0.001);

  const mixedNote =
    (summary.mixedCount || 0) > 0
      ? `${summary.mixedCount} mixed bill${summary.mixedCount === 1 ? '' : 's'} (split above, not extra sales)`
      : '';

  const paymentHtml = paymentRows.length
    ? kvTable(paymentRows.map((p) => row(p.label, money(p.amount))).join(''))
    : `<p class="empty-pay">No payments today</p>`;

  const cashSales = pay.cash || 0;
  const creditCash = enableCustomers ? summary.creditCashCollected || 0 : 0;
  const returnsCash = summary.returnsCashTotal || 0;
  const cashExpenses = summary.cashExpenses || 0;
  const supplierCash =
    (enableSuppliers ? summary.supplierCashPaid || 0 : 0) +
    (enablePurchases ? summary.purchaseCashPaid || 0 : 0);
  const countedLabel =
    closingCash == null || !Number.isFinite(closingCash) ? '—' : money(closingCash);

  const drawerRows = [
    row('Opening', money(openingCash)),
    row('Cash sales', plus(cashSales), false, 'in'),
    ...(enableCustomers ? [row('Credit collected (cash)', plus(creditCash), false, 'in')] : []),
    row('Returns (cash)', minus(returnsCash), false, 'out'),
    row('Expenses (cash)', minus(cashExpenses), false, 'out'),
    ...(enableSuppliers || enablePurchases
      ? [
          row(
            enableSuppliers ? 'Supplier / purchase cash' : 'Purchase cash',
            minus(supplierCash),
            false,
            'out'
          ),
        ]
      : []),
    row('Expected', money(expectedCash), true, undefined, 'rule'),
    row('Counted', countedLabel, true),
    row(varianceTitle, diffLabel, true, varianceTone),
  ].join('');

  const salesHint = [
    `${summary.invoiceCount || 0} bill${summary.invoiceCount === 1 ? '' : 's'}`,
    (summary.returnsCount || 0) > 0
      ? `${summary.returnsCount} return${summary.returnsCount === 1 ? '' : 's'}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const otherCells: string[] = [];
  if (enablePurchases) {
    otherCells.push(
      kpiCell('Purchases', money(summary.purchasesTotal || 0), `${summary.purchasesCount || 0} stock-in`)
    );
  }
  if (enableCustomers) {
    otherCells.push(
      kpiCell(
        'Credit collected',
        money(summary.creditCollected || 0),
        `${summary.creditPaymentsCount || 0} receipts`
      )
    );
  }
  otherCells.push(
    kpiCell('Expenses', money(summary.expensesTotal || 0), `${summary.expensesCount || 0} entries`)
  );

  const contactLine = [phone?.trim() ? `Tel: ${phone.trim()}` : '', email?.trim() || '']
    .filter(Boolean)
    .join(' · ');
  const addressBlock = [address?.trim(), contactLine].filter(Boolean).join('\n');

  const body = `
    <div class="page rpt-doc">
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
            <div class="report-title">Day Close</div>
            <div class="report-meta">
              <span class="report-date">${escapeHtml(formatDayKey(businessDate))}</span>
              <span class="badge${isClosed ? '' : ' open'}">${isClosed ? 'Closed' : 'Open'}</span>
            </div>
            ${closedBy ? `<div class="closed-by">Closed by ${escapeHtml(closedBy)}</div>` : ''}
          </div>
        </div>
      </div>

      <table class="kpi">
        <tr>
          ${kpiCell('Gross sales', money(summary.salesTotal || 0), `${summary.invoiceCount || 0} bills`)}
          ${kpiCell(
            'Returns',
            money(summary.returnsTotal || 0),
            `${summary.returnsCount || 0} slips`
          )}
          ${kpiCell('Expected cash', money(expectedCash))}
          ${kpiCell(varianceTitle, diffLabel, undefined, varianceTone)}
        </tr>
      </table>

      <table class="layout">
        <tbody>
        <tr>
          <td>
            <div class="block">
              ${sectionTitle('Sales', salesHint)}
              ${kvTable(
                [
                  row('Gross sales', money(summary.salesTotal || 0), true),
                  (summary.discountsTotal || 0) > 0.001
                    ? row('Discounts', money(summary.discountsTotal || 0))
                    : '',
                  (summary.returnsTotal || 0) > 0.001
                    ? row('Returns', money(summary.returnsTotal || 0))
                    : '',
                  includeProfit ? row('Profit after return', money(summary.profitTotal || 0), true) : '',
                ].join('')
              )}
            </div>
            <div class="block">
              ${sectionTitle('Payments')}
              ${paymentHtml}
              ${mixedNote ? `<p class="side">${escapeHtml(mixedNote)}</p>` : ''}
            </div>
          </td>
          <td>
            <div class="drawer">
              ${sectionTitle('Cash drawer')}
              ${kvTable(drawerRows)}
            </div>
          </td>
        </tr>
        </tbody>
      </table>

      ${
        otherCells.length
          ? `<div class="block">
              ${sectionTitle('Also today')}
              <table class="mini"><tr>${otherCells.join('')}</tr></table>
            </div>`
          : ''
      }

      ${
        notes
          ? `<p class="notes"><strong>Notes</strong> · ${escapeHtml(notes)}</p>`
          : ''
      }
      <p class="footnote">
        Expected = opening + cash in − cash out. Printed ${escapeHtml(new Date().toLocaleString())}.
      </p>
    </div>
    ${a4FooterPromoMetaHtml(undefined, 'report')}
  `;

  return wrapPrintDocument(
    buildPrintFileTitle(PRINT_FILE_STEMS.dayCloseReport, {
      timezone: DEFAULT_TIMEZONE,
    }),
    body,
    DAY_CLOSE_CSS
  );
}
