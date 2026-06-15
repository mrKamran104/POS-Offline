import { InvoiceSettings } from '@/types/pos';
import { mergePrintTemplate, SalesReportData } from './types';
import { escapeHtml, formatMoney, multilineHtml, openPrintDocument, wrapPrintDocument } from './utils';

const REPORT_CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; padding: 32px 40px; color: #111; max-width: 210mm; margin: 0 auto; }
  .header { border-bottom: 2px solid #111; padding-bottom: 16px; margin-bottom: 20px; }
  .header h1 { font-size: 24px; }
  .header p { color: #555; font-size: 13px; margin-top: 4px; }
  .period { background: #f0f4f8; border-radius: 8px; padding: 12px 16px; margin-bottom: 20px; font-size: 14px; }
  .metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 24px; }
  .metric { border: 1px solid #ddd; border-radius: 8px; padding: 12px; }
  .metric label { font-size: 11px; text-transform: uppercase; color: #666; display: block; margin-bottom: 4px; }
  .metric value { font-size: 18px; font-weight: 700; display: block; }
  h2 { font-size: 16px; margin: 20px 0 10px; border-bottom: 1px solid #ccc; padding-bottom: 6px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 13px; }
  th { text-align: left; padding: 8px 6px; background: #f5f5f5; border-bottom: 1px solid #ccc; font-size: 11px; text-transform: uppercase; }
  th.num, td.num { text-align: right; }
  td { padding: 7px 6px; border-bottom: 1px solid #eee; }
  .footer { margin-top: 24px; padding-top: 12px; border-top: 1px solid #ddd; font-size: 12px; color: #666; text-align: center; }
  @media print {
    body { padding: 16mm; }
    @page { size: A4; margin: 12mm; }
  }
`;

export function renderA4ReportHtml(
  report: SalesReportData,
  settings: InvoiceSettings,
  logoUrl?: string | null
): string {
  const tpl = mergePrintTemplate(settings.templateConfig);
  const sym = tpl.currencySymbol;

  const body = `
    <div class="header">
      ${logoUrl && tpl.a4.showLogo ? `<img src="${escapeHtml(logoUrl)}" alt="" style="max-height:48px;margin-bottom:8px;" />` : ''}
      <h1>${escapeHtml(settings.companyName)}</h1>
      <p>${escapeHtml(tpl.a4.reportTitle)}</p>
      ${settings.address ? `<p>${multilineHtml(settings.address)}</p>` : ''}
    </div>

    <div class="period">
      <strong>Period:</strong> ${escapeHtml(report.periodLabel)} &nbsp;|&nbsp;
      <strong>Generated:</strong> ${escapeHtml(report.generatedAt)}
    </div>

    <div class="metrics">
      <div class="metric"><label>Net Revenue</label><value>${formatMoney(report.totalRevenue, sym)}</value></div>
      <div class="metric"><label>Net Profit</label><value>${formatMoney(report.totalProfit, sym)}</value></div>
      <div class="metric"><label>Transactions</label><value>${report.totalTransactions}</value></div>
      <div class="metric"><label>Gross Sales</label><value>${formatMoney(report.grossRevenue, sym)}</value></div>
      <div class="metric"><label>Refunds</label><value>${formatMoney(report.totalRefunds, sym)} (${report.totalReturns})</value></div>
      <div class="metric"><label>Items Sold</label><value>${report.itemsSold}</value></div>
    </div>

    <h2>Top Products</h2>
    <table>
      <thead><tr><th>Product</th><th class="num">Qty</th><th class="num">Revenue</th></tr></thead>
      <tbody>
        ${
          report.topProducts.length
            ? report.topProducts
                .map(
                  (p) =>
                    `<tr><td>${escapeHtml(p.name)}</td><td class="num">${p.quantity}</td><td class="num">${formatMoney(p.revenue, sym)}</td></tr>`
                )
                .join('')
            : '<tr><td colspan="3">No product data</td></tr>'
        }
      </tbody>
    </table>

    <h2>Invoices (${report.invoices.length})</h2>
    <table>
      <thead>
        <tr><th>Invoice #</th><th>Date</th><th>Customer</th><th class="num">Items</th><th class="num">Total</th></tr>
      </thead>
      <tbody>
        ${
          report.invoices.length
            ? report.invoices
                .map(
                  (inv) =>
                    `<tr><td>${escapeHtml(inv.invoiceNumber)}</td><td>${escapeHtml(inv.date)}</td><td>${escapeHtml(inv.customerName)}</td><td class="num">${inv.itemCount}</td><td class="num">${formatMoney(inv.total, sym)}</td></tr>`
                )
                .join('')
            : '<tr><td colspan="5">No invoices in this period</td></tr>'
        }
      </tbody>
    </table>

    <div class="footer">${escapeHtml(tpl.a4.reportFooter)}</div>
  `;

  return wrapPrintDocument(tpl.a4.reportTitle, body, REPORT_CSS);
}

export function printA4Report(
  report: SalesReportData,
  settings: InvoiceSettings,
  logoUrl?: string | null
) {
  openPrintDocument(renderA4ReportHtml(report, settings, logoUrl), settings.companyName + ' — Report');
}
