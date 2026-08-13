import { Invoice, InvoiceSettings } from '@/types/pos';
import { formatShopDate } from '@/lib/shopLocale';
import { isTaxInvoice } from '@/lib/tax';
import { getEditionReceiptLine } from '@/lib/branding';
import { paymentRowsHtml } from './paymentLines';
import { mergePrintTemplate } from './types';
import { escapeHtml, formatPlainAmount, multilineHtml, openPrintDocument, wrapPrintDocument } from './utils';
import { formatSaleQtyLabel } from '@/lib/looseStock';
import { renderThermalItemBatchHtml } from './invoiceBatchPrint';
import { buildPrintFileTitle, PRINT_FILE_STEMS, titleFromPrintHtml } from './printFileTitle';

function compactQty(item: Invoice['items'][number]): string {
  if (item.saleUnit && item.unitsPerPack && item.unitsPerPack > 1) {
    return formatSaleQtyLabel(item.quantity, item.saleUnit, item.unitsPerPack);
  }
  const q = Math.round(item.quantity * 100) / 100;
  return Number.isInteger(q) ? String(q) : q.toFixed(2);
}

function thermalCss(paperWidth: '58mm' | '80mm') {
  const is58 = paperWidth === '58mm';
  const base = is58 ? 9 : 10;
  const shop = is58 ? 11 : 12;
  const small = is58 ? 8 : 9;
  const table = is58 ? 7.5 : 8.5;
  const total = is58 ? 10.5 : 12;

  return `
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body {
      height: auto;
      min-height: 0;
      overflow: visible;
    }
    body {
      font-family: Arial, Helvetica, sans-serif;
      font-size: ${base}px;
      line-height: 1.2;
      color: #000;
      width: ${paperWidth};
      max-width: ${paperWidth};
      margin: 0 auto;
      padding: 2mm 1.5mm;
      background: #fff;
      overflow-x: hidden;
    }
    .center { text-align: center; }
    .shop {
      font-size: ${shop}px;
      font-weight: 700;
      line-height: 1.15;
      margin-bottom: 2px;
      text-align: center;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .brand-row {
      text-align: left;
      margin-bottom: 2px;
    }
    .brand-row.has-logo {
      display: flex;
      align-items: stretch;
      justify-content: flex-start;
      gap: 6px;
    }
    .logo-slot {
      position: relative;
      flex: 0 0 ${is58 ? '42px' : '54px'};
      width: ${is58 ? '42px' : '54px'};
      align-self: stretch;
      min-height: 1px;
    }
    .logo-slot .logo {
      position: absolute;
      inset: 0;
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
      object-position: center center;
    }
    .brand-copy { min-width: 0; text-align: left; }
    .brand-row.has-logo .brand-copy { flex: 1; }
    .tagline {
      font-size: ${small}px;
      margin-bottom: 2px;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .label {
      font-size: ${small}px;
      font-weight: 700;
      letter-spacing: 0;
      text-transform: uppercase;
      margin: 2px 0 3px;
    }
    .contact {
      font-size: ${small}px;
      line-height: 1.2;
      margin-bottom: 1px;
      text-align: left;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .divider { border-top: 1px dashed #000; margin: 3px 0; }
    .divider-bold { border-top: 1.5px solid #000; margin: 3px 0; }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 4px;
      margin: 1px 0;
      font-size: ${small}px;
      min-width: 0;
    }
    .row > span:first-child { flex-shrink: 0; }
    .row .val {
      font-weight: 600;
      text-align: right;
      min-width: 0;
      max-width: 58%;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .items-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: ${table}px;
      margin-bottom: 1px;
    }
    .items-table th {
      font-weight: 700;
      text-align: left;
      border-bottom: 1px solid #000;
      padding: 1px 1px;
      vertical-align: bottom;
      line-height: 1.15;
    }
    .items-table td {
      padding: 1px 1px;
      vertical-align: top;
      line-height: 1.15;
    }
    .items-table .col-name {
      width: ${is58 ? '36%' : '38%'};
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .items-table th.col-qty,
    .items-table th.col-rate,
    .items-table th.col-disc,
    .items-table th.col-amt { text-align: right; }
    .items-table .col-qty { width: ${is58 ? '11%' : '10%'}; text-align: right; }
    .items-table .col-rate { width: ${is58 ? '18%' : '17%'}; text-align: right; }
    .items-table .col-disc { width: ${is58 ? '15%' : '14%'}; text-align: right; }
    .items-table .col-amt { width: ${is58 ? '20%' : '21%'}; text-align: right; font-weight: bold; }
    .items-table .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .item-batch-row td {
      font-size: ${Math.max(6.5, table - 0.5)}px;
      color: #333;
      padding-top: 0;
      padding-bottom: 2px;
      border-bottom: 1px dotted #ccc;
    }
    .totals {
      margin-top: 2px;
      font-size: ${small}px;
    }
    .totals-line {
      display: flex;
      justify-content: flex-end;
      gap: 6px;
      margin: 1px 0;
    }
    .totals-line span:first-child { min-width: ${is58 ? '64px' : '72px'}; text-align: right; }
    .totals-line span:last-child {
      min-width: ${is58 ? '56px' : '64px'};
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .grand-total {
      font-size: ${total}px;
      font-weight: 700;
      margin-top: 1px;
      padding-top: 2px;
      border-top: 1.5px solid #000;
    }
    .thank {
      text-align: left;
      font-weight: normal;
      font-size: ${small}px;
      line-height: 1.25;
      margin-top: 4px;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .footer {
      text-align: left;
      font-size: ${small}px;
      font-weight: normal;
      margin-top: 4px;
      line-height: 1.25;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .branding {
      text-align: center;
      font-size: ${Math.max(7, small - 1)}px;
      margin-top: 4px;
      line-height: 1.2;
      color: #333;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    @media print {
      body { padding: 0 1mm; }
      @page { size: ${paperWidth} auto; margin: 0; }
    }
  `;
}

export function renderThermalReceiptHtml(
  invoice: Invoice,
  settings: InvoiceSettings,
  logoUrl?: string | null
): string {
  const tpl = mergePrintTemplate(settings.templateConfig);
  const sym = tpl.currencySymbol;
  const w = tpl.thermal.paperWidth;
  const taxAmt = Number(invoice.tax) || 0;
  const taxDoc = isTaxInvoice(taxAmt, tpl.taxEnabled && taxAmt > 0);
  const docLabel = taxDoc ? 'TAX INVOICE' : tpl.thermal.receiptLabel;
  const taxLabel = tpl.taxLabel || 'VAT';

  const lines: string[] = [];
  const brandBits: string[] = [];
  if (tpl.thermal.showAddress && settings.address) {
    brandBits.push(`<div class="contact">${multilineHtml(settings.address)}</div>`);
  }
  if (tpl.thermal.showPhone && settings.phone) {
    brandBits.push(`<div class="contact">Tel: ${escapeHtml(settings.phone)}</div>`);
  }
  if (tpl.thermal.showEmail && settings.email) {
    brandBits.push(`<div class="contact">${escapeHtml(settings.email)}</div>`);
  }
  const showLogo = Boolean(logoUrl && tpl.thermal.showLogo);
  lines.push(`<div class="shop">${escapeHtml(settings.companyName)}</div>`);
  if (showLogo || brandBits.length) {
    lines.push(`<div class="brand-row${showLogo ? ' has-logo' : ''}">`);
    if (showLogo) {
      lines.push(
        `<div class="logo-slot"><img class="logo" src="${escapeHtml(logoUrl!)}" alt="" /></div>`
      );
    }
    if (brandBits.length) {
      lines.push('<div class="brand-copy">');
      lines.push(...brandBits);
      lines.push('</div>');
    }
    lines.push('</div>');
  }

  lines.push(`<div class="center label">${escapeHtml(docLabel)}</div>`);

  lines.push('<div class="divider-bold"></div>');

  lines.push(`<div class="row"><span>Receipt #</span><span class="val">${escapeHtml(invoice.invoiceNumber)}</span></div>`);
  lines.push(`<div class="row"><span>Date</span><span class="val">${formatShopDate(invoice.createdAt, tpl.timezone, 'datetime')}</span></div>`);

  if (tpl.thermal.showCustomer) {
    lines.push(`<div class="row"><span>Customer</span><span class="val">${escapeHtml(invoice.customerName)}</span></div>`);
  }

  if (tpl.thermal.showSalesman && invoice.salesman?.trim()) {
    lines.push(
      `<div class="row"><span>Salesman</span><span class="val">${escapeHtml(invoice.salesman.trim())}</span></div>`
    );
  } else if (tpl.thermal.showCashierLine) {
    const cashier = invoice.createdByName?.trim() || '';
    if (cashier) {
      lines.push(
        `<div class="row"><span>Cashier</span><span class="val">${escapeHtml(cashier)}</span></div>`
      );
    }
  }

  lines.push('<div class="divider"></div>');
  lines.push('<table class="items-table"><thead><tr>');
  lines.push('<th class="col-name">Name</th>');
  lines.push('<th class="col-qty num">Qty</th>');
  lines.push('<th class="col-rate num">Rate</th>');
  lines.push('<th class="col-disc num">Disc</th>');
  lines.push('<th class="col-amt num">Total</th>');
  lines.push('</tr></thead><tbody>');

  invoice.items.forEach((item) => {
    const lineDisc = Math.max(0, Number(item.discount) || 0);
    const lineNet = Math.max(0, Math.round(((Number(item.total) || 0) - lineDisc) * 100) / 100);
    const discCell = lineDisc > 0.001 ? formatPlainAmount(lineDisc) : '—';
    lines.push('<tr>');
    lines.push(`<td class="col-name">${escapeHtml(item.productName)}</td>`);
    lines.push(`<td class="col-qty num">${escapeHtml(compactQty(item))}</td>`);
    lines.push(`<td class="col-rate num">${formatPlainAmount(item.sellingPrice)}</td>`);
    lines.push(`<td class="col-disc num">${discCell}</td>`);
    lines.push(`<td class="col-amt num">${formatPlainAmount(lineNet)}</td>`);
    lines.push('</tr>');
    if (tpl.thermal.showBatchExpiry) {
      const batchHtml = renderThermalItemBatchHtml(item, tpl.timezone);
      if (batchHtml) {
        const batchText = batchHtml
          .replace(/<div class="item-batch">/g, '')
          .replace(/<\/div>/g, ' · ')
          .replace(/ · $/, '')
          .trim();
        lines.push(`<tr class="item-batch-row"><td colspan="5">${batchText}</td></tr>`);
      }
    }
  });

  lines.push('</tbody></table>');
  lines.push('<div class="divider"></div>');

  lines.push('<div class="totals">');
  lines.push(
    `<div class="totals-line"><span>Sub Total:</span><span>${formatPlainAmount(invoice.subtotal)}</span></div>`
  );
  if (invoice.discount > 0.001) {
    lines.push(
      `<div class="totals-line"><span>Discount:</span><span>-${formatPlainAmount(invoice.discount)}</span></div>`
    );
  }
  if (taxAmt > 0) {
    const rateHint = tpl.taxRatePercent > 0 ? ` (${tpl.taxRatePercent}%)` : '';
    lines.push(
      `<div class="totals-line"><span>${escapeHtml(taxLabel)}${rateHint}:</span><span>${formatPlainAmount(taxAmt)}</span></div>`
    );
  }
  lines.push(
    `<div class="totals-line grand-total"><span>Grand Total:</span><span>${formatPlainAmount(invoice.total)}</span></div>`
  );
  lines.push('</div>');
  lines.push('<div class="divider-bold"></div>');

  if (tpl.thermal.showPayment) {
    lines.push(paymentRowsHtml(invoice, sym, 'thermal'));
    lines.push('<div class="divider"></div>');
  }

  if (settings.footerText?.trim()) {
    lines.push(`<div class="thank">${multilineHtml(settings.footerText.trim())}</div>`);
  }

  lines.push(`<div class="branding">${escapeHtml(getEditionReceiptLine(tpl.shopType))}</div>`);

  const fileTitle = buildPrintFileTitle(PRINT_FILE_STEMS.saleReceipt, {
    id: invoice.invoiceNumber,
    timezone: tpl.timezone,
  });

  return wrapPrintDocument(fileTitle, lines.join('\n'), thermalCss(w));
}

export type PrintReceiptResult = {
  ok: boolean;
  /** Silent print failed and we opened the system dialog instead. */
  usedDialogFallback?: boolean;
  error?: string;
};

export async function printThermalReceipt(
  invoice: Invoice,
  settings: InvoiceSettings,
  logoUrl?: string | null
): Promise<PrintReceiptResult> {
  const html = renderThermalReceiptHtml(invoice, settings, logoUrl);
  const tpl = mergePrintTemplate(settings.templateConfig);
  const fileTitle = titleFromPrintHtml(html, `Receipt ${invoice.invoiceNumber}`);
  const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
  const useSilent = Boolean(api?.printHtmlSilent) && tpl.thermal.silentPrint !== false;

  let result: PrintReceiptResult = { ok: false };

  if (useSilent && api?.printHtmlSilent) {
    const silent = await api.printHtmlSilent({
      html,
      deviceName: tpl.thermal.printerName || undefined,
      silent: true,
    });
    if (silent?.ok) {
      result = { ok: true };
    } else {
      const dialogOk = openPrintDocument(html, fileTitle);
      result = {
        ok: dialogOk,
        usedDialogFallback: true,
        error: silent?.error || 'Direct print failed — opened print dialog',
      };
    }
  } else {
    result = { ok: openPrintDocument(html, fileTitle) };
  }

  if (result.ok && tpl.thermal.openCashDrawer && api?.openCashDrawer) {
    const printer = tpl.thermal.printerName?.trim() || undefined;
    void api.openCashDrawer(printer).catch(() => undefined);
  }

  return result;
}
