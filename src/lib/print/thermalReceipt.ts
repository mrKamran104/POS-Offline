import { Invoice, InvoiceSettings } from '@/types/pos';
import { parseStoredTimestamp } from '@/lib/shopLocale';
import { getReceiptPromoLine } from '@/lib/branding';
import { stripSaleNoteMeta } from '@/lib/paymentSplit';
import { paymentRowsHtml } from './paymentLines';
import { mergePrintTemplate } from './types';
import { escapeHtml, formatPlainAmount, multilineHtml, openPrintDocument, wrapPrintDocument } from './utils';
import { formatSaleQtyLabel } from '@/lib/looseStock';
import { saleTaxCaption } from '@/lib/tax';
import { renderThermalItemBatchHtml } from './invoiceBatchPrint';
import { buildPrintFileTitle, PRINT_FILE_STEMS, titleFromPrintHtml } from './printFileTitle';
import { fbrInvoiceQrDataUrl } from './fbrQrDataUrl';

export type ThermalReceiptOptions = {
  /** Saved-bill print (Sales / F11 reprint) — shows Reprint (n) + reprint time at the top. */
  reprint?: boolean;
  /** Explicit copy number; otherwise incremented per invoice on this device. */
  reprintCount?: number;
  reprintedAt?: Date | string;
  /** Pre-built QR data URL for FBR invoice number (async callers). */
  fbrQrDataUrl?: string | null;
};

function compactQty(item: Invoice['items'][number]): string {
  if (item.saleUnit && item.unitsPerPack && item.unitsPerPack > 1) {
    return formatSaleQtyLabel(item.quantity, item.saleUnit, item.unitsPerPack);
  }
  const q = Math.round(item.quantity * 100) / 100;
  return Number.isInteger(q) ? String(q) : q.toFixed(2);
}

function totalQtyLabel(items: Invoice['items']): string {
  const sum = items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
  const rounded = Math.round(sum * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function formatReceiptDateTime(date: Date | string, timeZone: string): string {
  const d = date instanceof Date ? date : parseStoredTimestamp(date);
  if (Number.isNaN(d.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value || '';
  const dayPeriod = get('dayPeriod').toLowerCase();
  return `${get('day')}-${get('month')}-${get('year')}, ${get('hour')}:${get('minute')}:${get('second')} ${dayPeriod}`;
}

function reprintStorageKey(invoiceId: string) {
  return `payilo.thermalReprint.${invoiceId}`;
}

function peekReprintCount(invoiceId: string): number {
  if (typeof localStorage === 'undefined') return 0;
  if (!invoiceId || invoiceId === 'preview') return 0;
  try {
    return Math.max(0, Number(localStorage.getItem(reprintStorageKey(invoiceId))) || 0);
  } catch {
    return 0;
  }
}

/** Persist after a successful print so opening preview does not advance the copy number. */
export function bumpThermalReprintCount(invoiceId: string): number {
  const n = peekReprintCount(invoiceId) + 1;
  if (typeof localStorage === 'undefined') return n;
  if (!invoiceId || invoiceId === 'preview') return n;
  try {
    localStorage.setItem(reprintStorageKey(invoiceId), String(n));
  } catch {
    /* private mode */
  }
  return n;
}

function nextReprintCount(invoiceId: string, explicit?: number): number {
  if (explicit != null && explicit > 0) return explicit;
  return peekReprintCount(invoiceId) + 1;
}

function thermalCss(paperWidth: '58mm' | '80mm') {
  const is58 = paperWidth === '58mm';
  const base = is58 ? 9 : 10;
  const shop = is58 ? 16 : 18;
  const small = is58 ? 8 : 9;
  const table = is58 ? 7.5 : 8.5;
  const grand = small + 2;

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
      padding: 2.5mm 1.5mm 3mm;
      background: #fff;
      overflow-x: hidden;
    }
    .center { text-align: center; }
    .reprint {
      display: flex;
      justify-content: space-between;
      gap: 6px;
      font-size: ${small}px;
      font-weight: 400;
      margin: 0 0 3px;
      min-width: 0;
    }
    .reprint .val {
      text-align: right;
      font-weight: 400;
      min-width: 0;
    }
    .shop {
      font-size: ${shop}px;
      font-weight: 700;
      line-height: 1.1;
      margin: 0 0 2px;
      text-align: center;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .brand-row {
      text-align: center;
      margin-bottom: 2px;
    }
    .brand-row.has-logo {
      display: flex;
      align-items: stretch;
      justify-content: flex-start;
      gap: 6px;
      text-align: left;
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
    .brand-copy { min-width: 0; text-align: center; }
    .brand-row.has-logo .brand-copy { flex: 1; text-align: left; }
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
      text-align: inherit;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .divider { border-top: 1px dashed #000; margin: 3px 0; }
    .divider-bold { border-top: 1.5px solid #000; margin: 3px 0; }
    .rule { border-top: 1px solid #000; margin: 3px 0; }
    .h { font-weight: 700; }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 4px;
      margin: 1px 0;
      font-size: ${small}px;
      min-width: 0;
    }
    .row > span:first-child { min-width: 0; overflow-wrap: anywhere; word-break: break-word; }
    .row .val {
      font-weight: 400;
      text-align: right;
      min-width: 0;
      max-width: 58%;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .party .val { font-weight: 400; max-width: 48%; }
    .remarks {
      font-size: ${small}px;
      font-weight: 400;
      margin: 1px 0 2px;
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
    .items-table .col-sn { width: ${is58 ? '8%' : '7%'}; text-align: center; }
    .items-table th.col-sn { text-align: center; }
    .items-table .col-name {
      width: ${is58 ? '32%' : '35%'};
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .items-table th.col-qty,
    .items-table th.col-rate,
    .items-table th.col-disc,
    .items-table th.col-amt { text-align: right; }
    .items-table .col-qty { width: ${is58 ? '11%' : '10%'}; text-align: right; }
    .items-table .col-rate { width: ${is58 ? '17%' : '16%'}; text-align: right; }
    .items-table .col-disc { width: ${is58 ? '14%' : '13%'}; text-align: right; }
    .items-table .col-amt { width: ${is58 ? '18%' : '19%'}; text-align: right; }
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
    .qty-sub {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      margin: 1px 0 2px;
      font-size: ${small}px;
      font-weight: 400;
    }
    .qty-sub .sub-right {
      display: flex;
      gap: 6px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .qty-sub .sub-right span:last-child { min-width: ${is58 ? '56px' : '64px'}; text-align: right; }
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
      font-size: ${grand}px;
      font-weight: 700;
      margin-top: 1px;
    }
    .pay-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      flex-wrap: wrap;
      gap: 4px 6px;
      margin: 3px 0;
      font-size: ${small}px;
    }
    .pay-cell {
      flex: 1 1 28%;
      min-width: 0;
      text-align: center;
      overflow-wrap: anywhere;
      word-break: break-word;
      font-variant-numeric: tabular-nums;
    }
    .pay-cell:first-child { text-align: left; }
    .pay-cell:last-child { text-align: right; }
    .pay-cell:only-child { text-align: left; }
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
    .branding {
      text-align: center;
      font-size: ${Math.max(7, small - 1)}px;
      margin-top: 2px;
      line-height: 1.2;
      color: #333;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .fbr-block {
      text-align: center;
      margin: 3px 0 2px;
      padding: 3px 0;
      border-top: 1px dashed #000;
      border-bottom: 1px dashed #000;
    }
    .fbr-title {
      font-weight: 700;
      font-size: ${Math.max(9, small + 1)}px;
      letter-spacing: 0.03em;
      margin-bottom: 2px;
    }
    .fbr-meta {
      font-size: ${small}px;
      text-align: left;
      margin: 1px 0;
    }
    .fbr-meta .h { font-weight: 700; }
    .fbr-qr {
      display: block;
      margin: 3px auto 1px;
      width: ${is58 ? '20mm' : '22mm'};
      height: ${is58 ? '20mm' : '22mm'};
      image-rendering: pixelated;
    }
    .fbr-pending {
      font-size: ${Math.max(7, small - 1)}px;
      color: #444;
      margin-top: 2px;
    }
      @media print {
      body { padding: 2mm 1mm 2.5mm; }
      @page { size: ${paperWidth} auto; margin: 0; }
    }
  `;
}

export function renderThermalReceiptHtml(
  invoice: Invoice,
  settings: InvoiceSettings,
  logoUrl?: string | null,
  options?: ThermalReceiptOptions
): string {
  const tpl = mergePrintTemplate(settings.templateConfig);
  const w = tpl.thermal.paperWidth;
  const taxAmt = Number(invoice.tax) || 0;
  const docLabel = tpl.thermal.receiptLabel;
  const taxLabel = tpl.taxLabel || 'VAT';
  const reprintCount = options?.reprint ? nextReprintCount(invoice.id, options.reprintCount) : 0;
  const reprintAt = options?.reprintedAt || new Date();

  const lines: string[] = [];
  if (reprintCount > 0) {
    lines.push(
      `<div class="reprint"><span>Reprint (${reprintCount})</span><span class="val">${escapeHtml(
        formatReceiptDateTime(reprintAt, tpl.timezone)
      )}</span></div>`
    );
  }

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

  lines.push(
    `<div class="row"><span><span class="h">Invoice #:</span> ${escapeHtml(
      invoice.invoiceNumber
    )}</span><span class="val">${escapeHtml(
      formatReceiptDateTime(invoice.createdAt, tpl.timezone)
    )}</span></div>`
  );

  const customer = tpl.thermal.showCustomer ? (invoice.customerName || '').trim() : '';
  const cashier =
    tpl.thermal.showCashierLine || tpl.thermal.showSalesman
      ? (invoice.createdByName || '').trim()
      : '';
  if (customer || cashier) {
    const left = customer
      ? `<span class="h">Customer:</span> ${escapeHtml(customer)}`
      : '';
    lines.push(
      `<div class="row party"><span>${left}</span><span class="val">${escapeHtml(cashier)}</span></div>`
    );
  }

  const remarks = stripSaleNoteMeta(invoice.notes);
  lines.push(
    `<div class="remarks"><span class="h">Remarks:</span>${
      remarks ? ` ${multilineHtml(remarks)}` : ''
    }</div>`
  );

  lines.push('<div class="divider"></div>');
  lines.push('<table class="items-table"><thead><tr>');
  lines.push('<th class="col-sn">#</th>');
  lines.push('<th class="col-name">Name</th>');
  lines.push('<th class="col-qty num">Qty</th>');
  lines.push('<th class="col-rate num">Rate</th>');
  lines.push('<th class="col-disc num">Disc</th>');
  lines.push('<th class="col-amt num">Total</th>');
  lines.push('</tr></thead><tbody>');

  invoice.items.forEach((item, idx) => {
    const lineDisc = Math.max(0, Number(item.discount) || 0);
    const lineNet = Math.max(0, Math.round(((Number(item.total) || 0) - lineDisc) * 100) / 100);
    const discCell = lineDisc > 0.001 ? formatPlainAmount(lineDisc) : '—';
    lines.push('<tr>');
    lines.push(`<td class="col-sn num">${idx + 1}</td>`);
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
        lines.push(`<tr class="item-batch-row"><td colspan="6">${batchText}</td></tr>`);
      }
    }
  });

  lines.push('</tbody></table>');
  lines.push('<div class="divider"></div>');
  lines.push(
    `<div class="qty-sub"><span>Total Qty: ${escapeHtml(totalQtyLabel(invoice.items))}</span><span class="sub-right"><span>Sub Total:</span><span>${formatPlainAmount(invoice.subtotal)}</span></span></div>`
  );
  lines.push('<div class="totals">');
  if (invoice.discount > 0.001) {
    lines.push(
      `<div class="totals-line"><span>Discount:</span><span>-${formatPlainAmount(invoice.discount)}</span></div>`
    );
  }
  if (taxAmt > 0) {
    const caption = saleTaxCaption(taxLabel, {
      shopRate: tpl.taxRatePercent,
      inclusive: tpl.taxInclusive,
      items: invoice.items,
    });
    lines.push(
      `<div class="totals-line"><span>${escapeHtml(caption)}:</span><span>${formatPlainAmount(taxAmt)}</span></div>`
    );
  }
  lines.push(
    `<div class="totals-line grand-total"><span>Grand Total:</span><span>${formatPlainAmount(invoice.total)}</span></div>`
  );
  lines.push('</div>');
  lines.push('<div class="rule"></div>');

  if (tpl.thermal.showPayment) {
    lines.push(paymentRowsHtml(invoice, 'thermal'));
  }

  if (settings.footerText?.trim()) {
    lines.push('<div class="divider"></div>');
    lines.push(`<div class="thank">${multilineHtml(settings.footerText.trim())}</div>`);
  }

  const fbr = tpl.fbr;
  if (fbr.enabled) {
    const fbrNo = String(invoice.fbrInvoiceNumber || '').trim();
    const ntn = String(fbr.sellerNTNCNIC || '').trim();
    lines.push('<div class="fbr-block">');
    lines.push('<div class="fbr-title">FBR Digital Invoicing</div>');
    if (ntn) {
      lines.push(
        `<div class="fbr-meta"><span class="h">NTN/CNIC:</span> ${escapeHtml(ntn)}</div>`
      );
    }
    if (fbrNo) {
      lines.push(
        `<div class="fbr-meta"><span class="h">FBR Invoice #:</span> ${escapeHtml(fbrNo)}</div>`
      );
      if (options?.fbrQrDataUrl) {
        lines.push(
          `<img class="fbr-qr" src="${escapeHtml(options.fbrQrDataUrl)}" alt="FBR QR" />`
        );
      }
    } else {
      const st = String(invoice.fbrStatus || 'pending');
      lines.push(
        `<div class="fbr-pending">FBR ${escapeHtml(st)}${
          invoice.fbrLastError ? ` — ${escapeHtml(String(invoice.fbrLastError).slice(0, 80))}` : ''
        }</div>`
      );
    }
    lines.push('</div>');
  }

  lines.push('<div class="divider"></div>');
  lines.push(`<div class="branding">${escapeHtml(getReceiptPromoLine(tpl.shopType, 'thermal'))}</div>`);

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
  logoUrl?: string | null,
  options?: ThermalReceiptOptions
): Promise<PrintReceiptResult> {
  const tpl = mergePrintTemplate(settings.templateConfig);
  let fbrQr = options?.fbrQrDataUrl ?? null;
  if (
    fbrQr == null &&
    tpl.fbr.enabled &&
    String(invoice.fbrInvoiceNumber || '').trim()
  ) {
    fbrQr = await fbrInvoiceQrDataUrl(String(invoice.fbrInvoiceNumber));
  }
  const html = renderThermalReceiptHtml(invoice, settings, logoUrl, {
    ...options,
    fbrQrDataUrl: fbrQr,
  });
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

  if (result.ok && options?.reprint) {
    bumpThermalReprintCount(invoice.id);
  }

  if (result.ok && tpl.thermal.openCashDrawer && api?.openCashDrawer) {
    const printer = tpl.thermal.printerName?.trim() || undefined;
    void api.openCashDrawer(printer).catch(() => undefined);
  }

  return result;
}
