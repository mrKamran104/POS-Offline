import { Invoice, InvoiceSettings } from '@/types/pos';
import { formatShopDate } from '@/lib/shopLocale';
import { isTaxInvoice } from '@/lib/tax';
import { getEditionReceiptLine } from '@/lib/branding';
import { paymentRowsHtml } from './paymentLines';
import { mergePrintTemplate } from './types';
import { escapeHtml, formatMoney, multilineHtml, openPrintDocument, wrapPrintDocument } from './utils';
import { formatSaleQtyLabel } from '@/lib/looseStock';
import { discountLabel, discountPercentOfSubtotal } from '@/lib/discount';
import { renderThermalItemBatchHtml } from './invoiceBatchPrint';
import { productLineLabel } from '@/lib/shopType';
import { buildPrintFileTitle, PRINT_FILE_STEMS, titleFromPrintHtml } from './printFileTitle';

function thermalCss(paperWidth: '58mm' | '80mm') {
  const is58 = paperWidth === '58mm';
  const base = is58 ? 10 : 11;
  const shop = is58 ? 13 : 14;
  const small = is58 ? 9 : 10;
  const total = is58 ? 12 : 14;

  return `
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body {
      height: auto;
      min-height: 0;
      overflow: visible;
    }
    body {
      font-family: 'Courier New', Courier, monospace;
      font-size: ${base}px;
      line-height: 1.35;
      color: #000;
      width: ${paperWidth};
      max-width: ${paperWidth};
      margin: 0 auto;
      padding: 3mm 2mm;
      background: #fff;
      overflow-x: hidden;
    }
    .center { text-align: center; }
    .shop {
      font-size: ${shop}px;
      font-weight: bold;
      margin-bottom: 2px;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .logo { max-height: ${is58 ? '36px' : '44px'}; max-width: 90%; object-fit: contain; margin: 0 auto 6px; display: block; }
    .tagline {
      font-size: ${small}px;
      margin-bottom: 4px;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .label {
      font-size: ${small}px;
      font-weight: bold;
      letter-spacing: 1px;
      margin: 4px 0 6px;
    }
    .contact {
      font-size: ${small}px;
      line-height: 1.4;
      margin-bottom: 2px;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .divider-bold { border-top: 2px solid #000; margin: 6px 0; }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 4px;
      margin: 2px 0;
      font-size: ${small}px;
      min-width: 0;
    }
    .row > span:first-child { flex-shrink: 0; }
    .row .val {
      font-weight: bold;
      text-align: right;
      min-width: 0;
      max-width: 58%;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .items-head {
      display: flex;
      justify-content: space-between;
      font-weight: bold;
      font-size: ${small}px;
      margin-bottom: 4px;
      border-bottom: 1px solid #000;
      padding-bottom: 2px;
    }
    .item { margin-bottom: 4px; }
    .item-name {
      font-weight: bold;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .item-line { display: flex; justify-content: space-between; padding-left: 2px; font-size: ${small}px; }
    .item-line.muted { color: #444; font-weight: normal; }
    .item-batch {
      font-size: ${Math.max(8, small - 1)}px;
      line-height: 1.25;
      padding-left: 2px;
      margin-top: 1px;
      color: #222;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .total-row {
      display: flex;
      justify-content: space-between;
      font-size: ${total}px;
      font-weight: bold;
      margin-top: 4px;
    }
    .thank {
      text-align: center;
      font-weight: bold;
      margin-top: 8px;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .footer {
      text-align: center;
      font-size: ${small}px;
      margin-top: 6px;
      line-height: 1.45;
      overflow-wrap: anywhere;
      word-break: break-word;
      max-width: 100%;
    }
    .branding {
      text-align: center;
      font-size: ${Math.max(8, small - 1)}px;
      margin-top: 8px;
      line-height: 1.35;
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

  if (logoUrl && tpl.thermal.showLogo) {
    lines.push(`<div class="center"><img class="logo" src="${escapeHtml(logoUrl)}" alt="" /></div>`);
  }

  lines.push(`<div class="center shop">${escapeHtml(settings.companyName)}</div>`);

  if (tpl.thermal.headerLine) {
    lines.push(`<div class="center tagline">${escapeHtml(tpl.thermal.headerLine)}</div>`);
  }

  lines.push(`<div class="center label">${escapeHtml(docLabel)}</div>`);

  if (tpl.thermal.showAddress && settings.address) {
    lines.push(`<div class="center contact">${multilineHtml(settings.address)}</div>`);
  }
  if (tpl.thermal.showPhone && settings.phone) {
    lines.push(`<div class="center contact">Tel: ${escapeHtml(settings.phone)}</div>`);
  }
  if (tpl.thermal.showEmail && settings.email) {
    lines.push(`<div class="center contact">${escapeHtml(settings.email)}</div>`);
  }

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
  lines.push(
    `<div class="items-head"><span>${productLineLabel(tpl.shopType)}</span><span>Amount</span></div>`
  );

  invoice.items.forEach((item) => {
    const qtyLabel =
      item.saleUnit && item.unitsPerPack
        ? formatSaleQtyLabel(item.quantity, item.saleUnit, item.unitsPerPack)
        : String(item.quantity);
    const lineDisc = Math.max(0, Number(item.discount) || 0);
    const lineNet = Math.max(0, Math.round(((Number(item.total) || 0) - lineDisc) * 100) / 100);
    lines.push('<div class="item">');
    lines.push(`<div class="item-name">${escapeHtml(item.productName)}</div>`);
    lines.push(
      `<div class="item-line"><span>${escapeHtml(qtyLabel)} x ${formatMoney(item.sellingPrice, sym)}</span><span>${formatMoney(lineNet, sym)}</span></div>`
    );
    if (lineDisc > 0.001) {
      const pct =
        Number(item.discountPercent) > 0
          ? Number(item.discountPercent)
          : item.total > 0
            ? Math.round((lineDisc / item.total) * 10000) / 100
            : 0;
      lines.push(
        `<div class="item-line muted"><span>Disc${pct > 0 ? ` ${pct}%` : ''}</span><span>-${formatMoney(lineDisc, sym)}</span></div>`
      );
    }
    if (tpl.thermal.showBatchExpiry) {
      const batchHtml = renderThermalItemBatchHtml(item, tpl.timezone);
      if (batchHtml) lines.push(batchHtml);
    }
    lines.push('</div>');
  });

  lines.push('<div class="divider"></div>');

  lines.push(`<div class="row"><span>Subtotal</span><span>${formatMoney(invoice.subtotal, sym)}</span></div>`);
  if (invoice.discount > 0) {
    const hasLineDisc = invoice.items.some(
      (i) => (Number(i.discount) || 0) > 0.001 || (Number(i.discountPercent) || 0) > 0.001
    );
    const discLabel = hasLineDisc
      ? 'Discount (lines)'
      : discountLabel(
          tpl.discountMode,
          discountPercentOfSubtotal(invoice.discount, invoice.subtotal)
        );
    lines.push(
      `<div class="row"><span>${escapeHtml(discLabel)}</span><span>-${formatMoney(invoice.discount, sym)}</span></div>`
    );
  }
  if (taxAmt > 0) {
    const rateHint = tpl.taxRatePercent > 0 ? ` (${tpl.taxRatePercent}%)` : '';
    lines.push(
      `<div class="row"><span>${escapeHtml(taxLabel)}${rateHint}</span><span>${formatMoney(taxAmt, sym)}</span></div>`
    );
  }

  lines.push('<div class="divider-bold"></div>');
  lines.push(`<div class="total-row"><span>TOTAL</span><span>${formatMoney(invoice.total, sym)}</span></div>`);
  lines.push('<div class="divider-bold"></div>');

  if (tpl.thermal.showPayment) {
    lines.push(paymentRowsHtml(invoice, sym, 'thermal'));
    lines.push('<div class="divider"></div>');
  }

  if (tpl.thermal.thankYouLine) {
    lines.push(`<div class="thank">${escapeHtml(tpl.thermal.thankYouLine)}</div>`);
  }

  const footerParts = [tpl.thermal.footerLine, settings.footerText].filter(Boolean);
  if (footerParts.length) {
    lines.push(`<div class="footer">${multilineHtml(footerParts.join('\n'))}</div>`);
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
