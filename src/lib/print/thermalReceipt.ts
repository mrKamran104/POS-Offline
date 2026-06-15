import { format } from 'date-fns';
import { Invoice, InvoiceSettings } from '@/types/pos';
import { mergePrintTemplate } from './types';
import { escapeHtml, formatMoney, multilineHtml, openPrintDocument, padLine, wrapPrintDocument } from './utils';

function thermalCss(paperWidth: '58mm' | '80mm') {
  const fontSize = paperWidth === '58mm' ? '10px' : '11px';
  return `
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: 'Courier New', Courier, monospace;
      font-size: ${fontSize};
      line-height: 1.35;
      color: #000;
      width: ${paperWidth};
      max-width: ${paperWidth};
      margin: 0 auto;
      padding: 3mm 2mm;
      background: #fff;
    }
    .center { text-align: center; }
    .bold { font-weight: bold; }
    .shop { font-size: ${paperWidth === '58mm' ? '13px' : '14px'}; font-weight: bold; letter-spacing: 0.5px; }
    .label { font-size: ${paperWidth === '58mm' ? '9px' : '10px'}; text-transform: uppercase; letter-spacing: 1px; }
    .muted { color: #333; font-size: ${paperWidth === '58mm' ? '9px' : '10px'}; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .divider-bold { border-top: 2px solid #000; margin: 8px 0; }
    .row { display: flex; justify-content: space-between; gap: 4px; margin: 2px 0; }
    .row-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .items-head { font-weight: bold; margin-bottom: 4px; }
    .item { margin-bottom: 4px; }
    .item-name { font-weight: 600; }
    .item-meta { display: flex; justify-content: space-between; padding-left: 4px; }
    .total-row { font-size: ${paperWidth === '58mm' ? '12px' : '14px'}; font-weight: bold; margin-top: 4px; }
    .thank { margin-top: 8px; font-weight: bold; }
    .footer { margin-top: 6px; font-size: ${paperWidth === '58mm' ? '9px' : '10px'}; }
    @media print {
      body { padding: 0 1mm; }
      @page { size: ${paperWidth} auto; margin: 0; }
    }
  `;
}

export function renderThermalReceiptHtml(
  invoice: Invoice,
  settings: InvoiceSettings
): string {
  const tpl = mergePrintTemplate(settings.templateConfig);
  const sym = tpl.currencySymbol;
  const w = tpl.thermal.paperWidth;
  const charWidth = w === '58mm' ? 28 : 36;

  const lines: string[] = [];

  lines.push(`<div class="center shop">${escapeHtml(settings.companyName)}</div>`);

  if (tpl.thermal.headerLine) {
    lines.push(`<div class="center muted">${escapeHtml(tpl.thermal.headerLine)}</div>`);
  }

  lines.push(`<div class="center label">${escapeHtml(tpl.thermal.receiptLabel)}</div>`);

  if (tpl.thermal.showAddress && settings.address) {
    lines.push(`<div class="center muted">${multilineHtml(settings.address)}</div>`);
  }
  if (tpl.thermal.showPhone && settings.phone) {
    lines.push(`<div class="center muted">Tel: ${escapeHtml(settings.phone)}</div>`);
  }

  lines.push('<div class="divider-bold"></div>');

  lines.push(`<div class="row"><span>Receipt #</span><span class="bold">${escapeHtml(invoice.invoiceNumber)}</span></div>`);
  lines.push(`<div class="row"><span>Date</span><span>${format(new Date(invoice.createdAt), 'dd MMM yyyy')}</span></div>`);
  lines.push(`<div class="row"><span>Time</span><span>${format(new Date(invoice.createdAt), 'h:mm a')}</span></div>`);

  if (tpl.thermal.showCustomer) {
    lines.push(`<div class="row"><span>Customer</span><span>${escapeHtml(invoice.customerName)}</span></div>`);
  }

  lines.push('<div class="divider"></div>');
  lines.push('<div class="items-head">ITEMS</div>');

  invoice.items.forEach((item) => {
    lines.push(`<div class="item">`);
    lines.push(`<div class="item-name">${escapeHtml(item.productName)}</div>`);
    lines.push(
      `<div class="item-meta"><span>${item.quantity} x ${formatMoney(item.sellingPrice, sym)}</span><span>${formatMoney(item.total, sym)}</span></div>`
    );
    lines.push(`</div>`);
  });

  lines.push('<div class="divider"></div>');

  lines.push(`<div class="row"><span>Subtotal</span><span>${formatMoney(invoice.subtotal, sym)}</span></div>`);
  if (invoice.discount > 0) {
    lines.push(`<div class="row"><span>Discount</span><span>-${formatMoney(invoice.discount, sym)}</span></div>`);
  }

  lines.push('<div class="divider-bold"></div>');
  lines.push(`<div class="row total-row"><span>TOTAL</span><span>${formatMoney(invoice.total, sym)}</span></div>`);
  lines.push('<div class="divider-bold"></div>');

  if (tpl.thermal.thankYouLine) {
    lines.push(`<div class="center thank">${escapeHtml(tpl.thermal.thankYouLine)}</div>`);
  }

  const footerParts = [tpl.thermal.footerLine, settings.footerText].filter(Boolean);
  if (footerParts.length) {
    lines.push(`<div class="center footer">${multilineHtml(footerParts.join('\n'))}</div>`);
  }

  lines.push(`<div class="center muted" style="margin-top:8px;">${escapeHtml(padLine('', invoice.invoiceNumber, charWidth))}</div>`);

  return wrapPrintDocument(
    `Receipt ${invoice.invoiceNumber}`,
    lines.join('\n'),
    thermalCss(w)
  );
}

export function printThermalReceipt(invoice: Invoice, settings: InvoiceSettings) {
  openPrintDocument(renderThermalReceiptHtml(invoice, settings), `Receipt ${invoice.invoiceNumber}`);
}
