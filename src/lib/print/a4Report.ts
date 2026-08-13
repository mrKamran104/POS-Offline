import { InvoiceSettings } from '@/types/pos';
import { mergePrintTemplate, SalesReportData } from './types';
import { A4_BASE_CSS } from './styles';
import { a4FooterPromoMetaHtml } from './brandingFooter';
import { escapeHtml, formatMoney, multilineHtml, openPrintDocument, wrapPrintDocument } from './utils';
import { buildPrintFileTitle, PRINT_FILE_STEMS, titleFromPrintHtml } from './printFileTitle';

const REPORT_CSS = `
  ${A4_BASE_CSS}
  .header {
    padding-bottom: 14px;
    border-bottom: 2px solid #111;
    margin-bottom: 16px;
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
  .header p {
    font-size: 11px;
    color: #555;
    line-height: 1.35;
    margin-top: 2px;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  .report-title { font-size: 15px; font-weight: 700; letter-spacing: 0.3px; }
  .report-date { font-size: 11px; color: #555; margin-top: 3px; }
  .period {
    font-size: 13px;
    margin-bottom: 20px;
    padding: 10px 0;
    border-bottom: 1px solid #ddd;
  }
  .summary {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 24px;
    font-size: 13px;
  }
  .summary td {
    padding: 8px 10px;
    border: 1px solid #ddd;
    width: 33.33%;
  }
  .summary .label { font-size: 11px; color: #666; text-transform: uppercase; display: block; margin-bottom: 2px; }
  .summary .value { font-size: 15px; font-weight: bold; }
  h2 {
    font-size: 14px;
    font-weight: bold;
    margin: 20px 0 8px;
    padding-bottom: 4px;
    border-bottom: 1px solid #ccc;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 16px;
    font-size: 12px;
  }
  th {
    text-align: left;
    padding: 7px 6px;
    font-size: 11px;
    text-transform: uppercase;
    color: #555;
    border-bottom: 1px solid #999;
    background: #f5f5f5;
  }
  th.num, td.num { text-align: right; }
  td { padding: 7px 6px; border-bottom: 1px solid #eee; }
  tfoot td {
    font-weight: bold;
    border-top: 1px solid #999;
    background: #f9f9f9;
  }
  .empty { text-align: center; color: #888; padding: 16px; }
  .doc-footer {
    margin-top: 20px;
    padding-top: 12px;
    border-top: 1px solid #ddd;
    text-align: left;
    font-size: 11px;
    font-weight: normal;
    color: #555;
    line-height: 1.45;
    white-space: pre-line;
  }
`;

export function renderA4ReportHtml(
  report: SalesReportData,
  settings: InvoiceSettings,
  logoUrl?: string | null
): string {
  const tpl = mergePrintTemplate(settings.templateConfig);
  const sym = tpl.currencySymbol;
  const isPharmacy = tpl.shopType === 'pharmacy';
  const productNoun = isPharmacy ? 'Medicines' : 'Products';
  const itemsSoldLabel = isPharmacy ? 'Medicines Sold' : 'Items Sold';
  const invoiceTotal = report.invoices.reduce((s, inv) => s + inv.total, 0);

  const topProductsRows = report.topProducts.length
    ? report.topProducts
        .map(
          (p, i) =>
            `<tr><td>${i + 1}</td><td>${escapeHtml(p.name)}</td><td class="num">${p.quantity}</td><td class="num">${formatMoney(p.revenue, sym)}</td></tr>`
        )
        .join('')
    : `<tr><td colspan="4" class="empty">No ${isPharmacy ? 'medicine' : 'product'} data</td></tr>`;

  const invoiceRows = report.invoices.length
    ? report.invoices
        .map(
          (inv) =>
            `<tr><td>${escapeHtml(inv.invoiceNumber)}</td><td>${escapeHtml(inv.date)}</td><td>${escapeHtml(inv.customerName)}</td><td class="num">${inv.itemCount}</td><td class="num">${formatMoney(inv.total, sym)}</td></tr>`
        )
        .join('')
    : '<tr><td colspan="5" class="empty">No invoices in this period</td></tr>';

  const body = `
    <div class="page">
      <div class="header">
        <div class="header-top">
          <div class="header-brand">
            ${logoUrl ? `<div class="logo-slot"><img class="logo" src="${escapeHtml(logoUrl)}" alt="" /></div>` : ''}
            <div class="header-copy">
              <h1>${escapeHtml(settings.companyName)}</h1>
              ${settings.address ? `<p>${multilineHtml(settings.address)}</p>` : ''}
              ${settings.phone ? `<p>Tel: ${escapeHtml(settings.phone)}</p>` : ''}
            </div>
          </div>
          <div class="header-right">
            <div class="report-title">${escapeHtml(tpl.a4.reportTitle)}</div>
            <div class="report-date">${escapeHtml(report.generatedAt)}</div>
          </div>
        </div>
      </div>

      <div class="period">
        <strong>Period:</strong> ${escapeHtml(report.periodLabel)}
      </div>

      <table class="summary">
        <tr>
          <td><span class="label">Net Revenue</span><span class="value">${formatMoney(report.totalRevenue, sym)}</span></td>
          ${
            report.showProfit !== false
              ? `<td><span class="label">Net Profit</span><span class="value">${formatMoney(report.totalProfit, sym)}</span></td>`
              : `<td><span class="label">Refunds</span><span class="value">${formatMoney(report.totalRefunds, sym)} (${report.totalReturns})</span></td>`
          }
          <td><span class="label">Transactions</span><span class="value">${report.totalTransactions}</span></td>
        </tr>
        <tr>
          <td><span class="label">Gross Sales</span><span class="value">${formatMoney(report.grossRevenue, sym)}</span></td>
          ${
            report.showProfit !== false
              ? `<td><span class="label">Refunds</span><span class="value">${formatMoney(report.totalRefunds, sym)} (${report.totalReturns})</span></td>`
              : `<td><span class="label">${itemsSoldLabel}</span><span class="value">${report.itemsSold}</span></td>`
          }
          <td><span class="label">${report.showProfit !== false ? itemsSoldLabel : 'Bills listed'}</span><span class="value">${report.showProfit !== false ? report.itemsSold : report.invoices.length}</span></td>
        </tr>
      </table>

      <h2>Top ${productNoun}</h2>
      <table>
        <thead><tr><th>#</th><th>${isPharmacy ? 'Medicine' : 'Product'}</th><th class="num">Qty</th><th class="num">Revenue</th></tr></thead>
        <tbody>${topProductsRows}</tbody>
      </table>

      <h2>Invoices (${report.invoices.length}${report.billsNote ? ` · ${escapeHtml(report.billsNote)}` : ''})</h2>
      <table>
        <thead>
          <tr><th>Invoice #</th><th>Date</th><th>Customer</th><th class="num">${isPharmacy ? 'Lines' : 'Items'}</th><th class="num">Total</th></tr>
        </thead>
        <tbody>${invoiceRows}</tbody>
        ${
          report.invoices.length
            ? `<tfoot><tr><td colspan="4" class="num">${
                report.billsNote ? 'Listed bills subtotal' : 'Total'
              }</td><td class="num">${formatMoney(invoiceTotal, sym)}</td></tr></tfoot>`
            : ''
        }
      </table>

      ${
        settings.footerText?.trim()
          ? `<p class="doc-footer">${multilineHtml(settings.footerText.trim())}</p>`
          : ''
      }
      ${a4FooterPromoMetaHtml(tpl.shopType)}
    </div>
  `;

  const fileTitle = buildPrintFileTitle(PRINT_FILE_STEMS.salesReport, { timezone: tpl.timezone });

  return wrapPrintDocument(fileTitle, body, REPORT_CSS);
}

export function printA4Report(
  report: SalesReportData,
  settings: InvoiceSettings,
  logoUrl?: string | null
) {
  const html = renderA4ReportHtml(report, settings, logoUrl);
  return openPrintDocument(html, titleFromPrintHtml(html, 'Sales-Report'));
}
