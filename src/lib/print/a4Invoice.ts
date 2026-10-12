import { Invoice, InvoiceSettings } from '@/types/pos';
import { formatShopDate } from '@/lib/shopLocale';
import { formatTotalReceiptQtyLabel } from '@/lib/looseStock';
import { paymentRowsHtml } from './paymentLines';
import { a4FooterPromoMetaHtml } from './brandingFooter';
import { mergePrintTemplate } from './types';
import { A4_BASE_CSS } from './styles';
import { escapeHtml, formatPlainAmount, multilineHtml, openPrintDocument, wrapPrintDocument } from './utils';
import { buildA4InvoiceTableRows } from './invoiceBatchPrint';
import { saleTaxCaption } from '@/lib/tax';
import { productLineLabel } from '@/lib/shopType';
import { buildPrintFileTitle, PRINT_FILE_STEMS, titleFromPrintHtml } from './printFileTitle';
import { fbrInvoiceQrDataUrl } from './fbrQrDataUrl';

export type A4InvoiceRenderOptions = {
  fbrQrDataUrl?: string | null;
};

export const A4_INVOICE_CSS = `
  ${A4_BASE_CSS}
  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    flex-wrap: nowrap;
    padding-bottom: 16px;
    border-bottom: 2px solid #111;
    margin-bottom: 20px;
  }
  .brand {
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
  .brand-copy { min-width: 0; }
  .brand h1 {
    font-size: 16px;
    font-weight: 700;
    margin: 0;
    line-height: 1.2;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  .brand p {
    font-size: 11px;
    color: #444;
    line-height: 1.35;
    margin-top: 2px;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  .doc-side { text-align: right; flex-shrink: 0; }
  .doc-title { font-size: 18px; font-weight: bold; letter-spacing: 1px; margin-bottom: 8px; }
  .doc-no { font-size: 13px; font-weight: bold; }
  .meta {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
    margin-bottom: 20px;
    font-size: 13px;
  }
  .meta h3 {
    font-size: 11px;
    text-transform: uppercase;
    color: #666;
    margin-bottom: 6px;
    letter-spacing: 0.5px;
  }
  .meta p { margin: 2px 0; }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 20px;
    font-size: 13px;
  }
  th {
    text-align: left;
    padding: 8px 6px;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.3px;
    border-bottom: 2px solid #111;
    color: #333;
  }
  th.num, td.num { text-align: right; }
  th.center, td.center { text-align: center; }
  td { padding: 8px 6px; border-bottom: 1px solid #ddd; vertical-align: top; }
  td.batch, td.expiry { font-family: 'Courier New', Courier, monospace; font-size: 11px; color: #444; }
  td.item-muted { color: #888; font-size: 12px; }
  .bottom {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 24px;
    margin-top: 8px;
  }
  .notes { flex: 1; max-width: 360px; font-size: 12px; color: #555; line-height: 1.5; }
  .notes h4 { font-size: 11px; text-transform: uppercase; color: #666; margin-bottom: 6px; }
  .qty-total {
    flex: 1;
    font-size: 13px;
    padding: 6px 0;
  }
  .totals { width: 240px; flex-shrink: 0; }
  .totals-row {
    display: flex;
    justify-content: space-between;
    padding: 6px 0;
    font-size: 13px;
  }
  .totals-row.subtotal { border-bottom: 1px solid #ddd; }
  .totals-row.grand {
    font-size: 16px;
    font-weight: bold;
    border-top: 2px solid #111;
    padding-top: 10px;
    margin-top: 4px;
  }
  .footer {
    margin-top: 20px;
    padding-top: 10px;
    border-top: 1px solid #ddd;
    text-align: left;
    font-size: 11px;
    font-weight: normal;
    color: #666;
    line-height: 1.45;
    white-space: pre-line;
  }
  .fbr-block {
    margin-top: 16px;
    padding: 12px 14px;
    border: 1px solid #ccc;
    border-radius: 4px;
    font-size: 12px;
  }
  .fbr-title {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin-bottom: 6px;
  }
  .fbr-meta { margin: 2px 0; color: #333; }
  .fbr-meta .h { font-weight: 700; }
  .fbr-qr {
    display: block;
    width: 96px;
    height: 96px;
    margin-top: 8px;
  }
  .fbr-pending { margin-top: 4px; color: #666; font-size: 11px; }
`;

export function renderA4InvoiceHtml(
  invoice: Invoice,
  settings: InvoiceSettings,
  logoUrl?: string | null,
  options?: A4InvoiceRenderOptions
): string {
  const tpl = mergePrintTemplate(settings.templateConfig);
  const a4 = tpl.a4;
  const taxAmt = Number(invoice.tax) || 0;
  const docTitle = a4.invoiceTitle || 'SALE INVOICE';
  const taxLabel = tpl.taxLabel || 'VAT';

  const contactBits: string[] = [];
  if (a4.showPhone && settings.phone) contactBits.push(`Tel: ${escapeHtml(settings.phone)}`);
  if (a4.showEmail && settings.email) contactBits.push(escapeHtml(settings.email));

  const cashier = (invoice.createdByName || invoice.salesman || '').trim();
  const showBatch = tpl.a4.showBatchExpiry;
  const lineLabel = productLineLabel(tpl.shopType);

  const tableRows: { index: number; row: ReturnType<typeof buildA4InvoiceTableRows>[number] }[] = [];
  invoice.items.forEach((item, itemIndex) => {
    const lines = buildA4InvoiceTableRows(item, showBatch, tpl.timezone);
    lines.forEach((row) => {
      tableRows.push({ index: itemIndex + 1, row });
    });
  });
  const showLineDisc = invoice.items.some(
    (i) => (Number(i.discount) || 0) > 0.001 || (Number(i.discountPercent) || 0) > 0.001
  );

  const body = `
    <div class="page rpt-doc">
      <div class="header">
        <div class="brand">
          ${logoUrl && a4.showLogo ? `<div class="logo-slot"><img class="logo" src="${escapeHtml(logoUrl)}" alt="" /></div>` : ''}
          <div class="brand-copy">
            <h1>${escapeHtml(settings.companyName)}</h1>
            ${a4.showAddress && settings.address ? `<p>${multilineHtml(settings.address)}</p>` : ''}
            ${contactBits.length ? `<p>${contactBits.join(' · ')}</p>` : ''}
          </div>
        </div>
        <div class="doc-side">
          <div class="doc-title">${escapeHtml(docTitle)}</div>
          <div class="doc-no">${escapeHtml(invoice.invoiceNumber)}</div>
        </div>
      </div>

      <div class="meta">
        <div>
          <h3>Invoice Details</h3>
          <p><strong>No:</strong> ${escapeHtml(invoice.invoiceNumber)}</p>
          <p><strong>Date:</strong> ${formatShopDate(invoice.createdAt, tpl.timezone, 'long')}</p>
          ${
            a4.showSalesman && cashier
              ? `<p><strong>Cashier:</strong> ${escapeHtml(cashier)}</p>`
              : ''
          }
          ${a4.showPayment ? paymentRowsHtml(invoice, 'a4') : ''}
        </div>
        <div>
          <h3>Bill To</h3>
          ${
            a4.showCustomer
              ? `<p><strong>${escapeHtml(invoice.customerName)}</strong></p>`
              : '<p><strong>Customer</strong></p>'
          }
          ${invoice.notes ? `<p>${escapeHtml(invoice.notes)}</p>` : ''}
        </div>
      </div>

      <table class="rpt">
        <thead>
          <tr>
            <th style="width:32px">#</th>
            <th>${lineLabel}</th>
            ${showBatch ? '<th style="width:88px">Batch</th><th style="width:88px">Expiry</th>' : ''}
            <th class="center" style="width:48px">Qty</th>
            <th class="num" style="width:90px">Price</th>
            ${showLineDisc ? '<th class="num" style="width:72px">Disc</th>' : ''}
            <th class="num" style="width:90px">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${tableRows
            .map(
              ({ index, row }) => `
            <tr>
              <td>${index}</td>
              <td>${
                row.itemName
                  ? escapeHtml(row.itemName)
                  : '<span class="item-muted">—</span>'
              }</td>
              ${showBatch ? `<td class="batch">${escapeHtml(row.batch)}</td><td class="expiry">${escapeHtml(row.expiry)}</td>` : ''}
              <td class="center">${row.qty}</td>
              <td class="num">${formatPlainAmount(row.price)}</td>
              ${
                showLineDisc
                  ? `<td class="num">${
                      row.discAmount != null && row.discAmount > 0
                        ? `-${formatPlainAmount(row.discAmount)}`
                        : '—'
                    }</td>`
                  : ''
              }
              <td class="num">${formatPlainAmount(row.amount)}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>

      <div class="bottom">
        <div class="qty-total">Total Qty: ${escapeHtml(formatTotalReceiptQtyLabel(invoice.items))}</div>
        <div class="totals">
          <div class="totals-row subtotal"><span>Subtotal</span><span>${formatPlainAmount(invoice.subtotal)}</span></div>
          ${
            invoice.discount > 0
              ? `<div class="totals-row"><span>Discount</span><span>-${formatPlainAmount(invoice.discount)}</span></div>`
              : ''
          }
          ${
            taxAmt > 0
              ? `<div class="totals-row"><span>${escapeHtml(
                  saleTaxCaption(taxLabel, {
                    shopRate: tpl.taxRatePercent,
                    inclusive: tpl.taxInclusive,
                    items: invoice.items,
                  })
                )}</span><span>${formatPlainAmount(taxAmt)}</span></div>`
              : ''
          }
          <div class="totals-row grand"><span>Total</span><span>${formatPlainAmount(invoice.total)}</span></div>
        </div>
      </div>

      ${
        settings.footerText?.trim()
          ? `<div class="footer">${multilineHtml(settings.footerText.trim())}</div>`
          : ''
      }
      ${(() => {
        const fbr = tpl.fbr;
        if (!fbr?.enabled) return '';
        const fbrNo = String(invoice.fbrInvoiceNumber || '').trim();
        const ntn = String(fbr.sellerNTNCNIC || '').trim();
        const parts = ['<div class="fbr-block">', '<div class="fbr-title">FBR Digital Invoicing</div>'];
        if (ntn) {
          parts.push(
            `<div class="fbr-meta"><span class="h">NTN/CNIC:</span> ${escapeHtml(ntn)}</div>`
          );
        }
        if (fbrNo) {
          parts.push(
            `<div class="fbr-meta"><span class="h">FBR Invoice #:</span> ${escapeHtml(fbrNo)}</div>`
          );
          if (options?.fbrQrDataUrl) {
            parts.push(
              `<img class="fbr-qr" src="${escapeHtml(options.fbrQrDataUrl)}" alt="FBR QR" />`
            );
          }
        } else {
          const st = String(invoice.fbrStatus || 'pending');
          parts.push(
            `<div class="fbr-pending">FBR ${escapeHtml(st)}${
              invoice.fbrLastError
                ? ` — ${escapeHtml(String(invoice.fbrLastError).slice(0, 80))}`
                : ''
            }</div>`
          );
        }
        parts.push('</div>');
        return parts.join('');
      })()}
    </div>
    ${a4FooterPromoMetaHtml(tpl.shopType, 'a4')}
  `;

  const fileTitle = buildPrintFileTitle(PRINT_FILE_STEMS.saleInvoice, {
    id: invoice.invoiceNumber,
    timezone: tpl.timezone,
  });

  return wrapPrintDocument(fileTitle, body, A4_INVOICE_CSS);
}

export function printA4Invoice(
  invoice: Invoice,
  settings: InvoiceSettings,
  logoUrl?: string | null,
  options?: A4InvoiceRenderOptions
): boolean {
  const html = renderA4InvoiceHtml(invoice, settings, logoUrl, options);
  return openPrintDocument(html, titleFromPrintHtml(html, `Invoice ${invoice.invoiceNumber}`));
}

/** Async helper: build FBR QR then print A4 (for Sales / POS). */
export async function printA4InvoiceWithFbr(
  invoice: Invoice,
  settings: InvoiceSettings,
  logoUrl?: string | null
): Promise<boolean> {
  let fbrQr: string | null = null;
  const tpl = mergePrintTemplate(settings.templateConfig);
  if (tpl.fbr?.enabled && invoice.fbrInvoiceNumber) {
    fbrQr = await fbrInvoiceQrDataUrl(String(invoice.fbrInvoiceNumber));
  }
  return printA4Invoice(invoice, settings, logoUrl, { fbrQrDataUrl: fbrQr });
}
