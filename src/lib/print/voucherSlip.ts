import type { InvoiceSettings } from '@/types/pos';
import { getReceiptPromoLine } from '@/lib/branding';
import { mergePrintTemplate } from './types';
import { escapeHtml, formatPlainAmount, multilineHtml, wrapPrintDocument } from './utils';
import { buildPrintFileTitle, PRINT_FILE_STEMS } from './printFileTitle';

export type VoucherSlip = {
  voucherType: 'payment' | 'receipt';
  voucherNumber: string;
  partyName: string;
  amount: number;
  method: string;
  notes?: string;
  createdAt: string;
};

function voucherCss(paperWidth: '58mm' | '80mm') {
  const is58 = paperWidth === '58mm';
  const base = is58 ? 9 : 10;
  const shop = is58 ? 11 : 12;
  const small = is58 ? 8 : 9;
  const total = is58 ? 12 : 14;

  return `
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { height: auto; min-height: 0; overflow: visible; }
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
    .shop {
      font-size: ${shop}px;
      font-weight: 700;
      line-height: 1.15;
      margin-bottom: 2px;
      text-align: center;
      overflow-wrap: anywhere;
      word-break: break-word;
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
      object-position: left center;
    }
    .brand-copy { min-width: 0; text-align: center; }
    .brand-row.has-logo .brand-copy { flex: 1; text-align: left; }
    .contact {
      font-size: ${small}px;
      line-height: 1.2;
      margin-bottom: 1px;
      text-align: inherit;
      overflow-wrap: anywhere;
    }
    .label {
      font-size: ${small}px;
      font-weight: 700;
      text-transform: uppercase;
      text-align: center;
      margin: 4px 0 3px;
    }
    .divider { border-top: 1px dashed #000; margin: 3px 0; }
    .divider-bold { border-top: 1.5px solid #000; margin: 3px 0; }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 4px;
      margin: 2px 0;
      font-size: ${small}px;
    }
    .row .val {
      font-weight: 600;
      text-align: right;
      min-width: 0;
      max-width: 62%;
      overflow-wrap: anywhere;
    }
    .amount {
      text-align: center;
      font-size: ${total}px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      margin: 6px 0 4px;
    }
    .thank {
      text-align: left;
      font-size: ${small}px;
      margin-top: 4px;
      overflow-wrap: anywhere;
    }
    .branding {
      text-align: center;
      font-size: ${Math.max(7, small - 1)}px;
      margin-top: 4px;
      color: #333;
    }
    @media print {
      body { padding: 0 1mm; }
      @page { size: ${paperWidth} auto; margin: 0; }
    }
  `;
}

export function renderVoucherSlipHtml(
  voucher: VoucherSlip,
  settings: InvoiceSettings,
  methodLabel: string,
  formattedWhen: string,
  logoUrl?: string | null
): string {
  const tpl = mergePrintTemplate(settings.templateConfig);
  const w = tpl.thermal.paperWidth;
  const isPayment = voucher.voucherType === 'payment';
  const docLabel = isPayment ? 'Payment Voucher' : 'Receipt Voucher';
  const partyLabel = isPayment ? 'Paid to' : 'Received from';
  const stem = isPayment ? PRINT_FILE_STEMS.paymentVoucher : PRINT_FILE_STEMS.receiptVoucher;

  const lines: string[] = [];
  lines.push(`<div class="shop">${escapeHtml(settings.companyName)}</div>`);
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

  lines.push('<div class="divider-bold"></div>');
  lines.push(`<div class="label">${escapeHtml(docLabel)}</div>`);
  lines.push('<div class="divider"></div>');

  lines.push(`<div class="row"><span>Voucher</span><span class="val">${escapeHtml(voucher.voucherNumber)}</span></div>`);
  lines.push(`<div class="row"><span>Date</span><span class="val">${escapeHtml(formattedWhen)}</span></div>`);
  lines.push(`<div class="row"><span>${partyLabel}</span><span class="val">${escapeHtml(voucher.partyName)}</span></div>`);
  lines.push(`<div class="row"><span>Method</span><span class="val">${escapeHtml(methodLabel)}</span></div>`);
  lines.push(`<div class="amount">${escapeHtml(formatPlainAmount(voucher.amount))}</div>`);

  if (voucher.notes?.trim()) {
    lines.push('<div class="divider"></div>');
    lines.push(`<div class="thank">${multilineHtml(voucher.notes.trim())}</div>`);
  }

  if (settings.footerText?.trim()) {
    lines.push(`<div class="thank">${multilineHtml(settings.footerText.trim())}</div>`);
  }
  lines.push(`<div class="branding">${escapeHtml(getReceiptPromoLine(tpl.shopType, 'thermal'))}</div>`);

  const fileTitle = buildPrintFileTitle(stem, {
    id: voucher.voucherNumber,
    timezone: tpl.timezone,
  });

  return wrapPrintDocument(fileTitle, lines.join('\n'), voucherCss(w));
}
