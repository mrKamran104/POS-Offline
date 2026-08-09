import { Invoice, InvoiceSettings } from '@/types/pos';
import { formatShopDate } from '@/lib/shopLocale';
import { isTaxInvoice } from '@/lib/tax';
import { getEditionReceiptLine } from '@/lib/branding';
import { paymentRowsHtml } from './paymentLines';
import { mergePrintTemplate } from './types';
import { A4_BASE_CSS } from './styles';
import { escapeHtml, formatMoney, multilineHtml, openPrintDocument, wrapPrintDocument } from './utils';
import { buildA4InvoiceTableRows } from './invoiceBatchPrint';
import { discountLabel, discountPercentOfSubtotal } from '@/lib/discount';
import { productLineLabel } from '@/lib/shopType';
import { buildPrintFileTitle, PRINT_FILE_STEMS, titleFromPrintHtml } from './printFileTitle';
const A4_INVOICE_CSS = `
  ${A4_BASE_CSS}
  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 20px;
    padding-bottom: 16px;
    border-bottom: 2px solid #111;
    margin-bottom: 20px;
  }
  .brand { flex: 1; }
  .logo { max-height: 60px; max-width: 160px; object-fit: contain; margin-bottom: 8px; display: block; }
  .brand h1 {
    font-size: 20px;
    font-weight: bold;
    margin-bottom: 6px;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  .brand p {
    font-size: 12px;
    color: #444;
    line-height: 1.5;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  .doc-side { text-align: right; }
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
  .totals { width: 240px; flex-shrink: 0; }
  .totals-row {
    display: flex;
    justify-content: space-between;
    padding: 6px 0;
    border-bottom: 1px solid #ddd;
    font-size: 13px;
  }
  .totals-row.grand {
    font-size: 16px;
    font-weight: bold;
    border-top: 2px solid #111;
    border-bottom: none;
    padding-top: 10px;
    margin-top: 4px;
  }
  .footer {
    margin-top: 32px;
    padding-top: 12px;
    border-top: 1px solid #ddd;
    text-align: center;
    font-size: 11px;
    color: #666;
  }
  .branding {
    margin-top: 16px;
    text-align: center;
    font-size: 10px;
    color: #888;
  }
`;

export function renderA4InvoiceHtml(
  invoice: Invoice,
  settings: InvoiceSettings,
  logoUrl?: string | null
): string {
  const tpl = mergePrintTemplate(settings.templateConfig);
  const sym = tpl.currencySymbol;
  const a4 = tpl.a4;
  const taxAmt = Number(invoice.tax) || 0;
  const taxDoc = isTaxInvoice(taxAmt, tpl.taxEnabled && taxAmt > 0);
  const docTitle = taxDoc ? 'TAX INVOICE' : a4.invoiceTitle || 'INVOICE';
  const taxLabel = tpl.taxLabel || 'VAT';

  const contactBits: string[] = [];
  if (a4.showPhone && settings.phone) contactBits.push(`Tel: ${escapeHtml(settings.phone)}`);
  if (a4.showEmail && settings.email) contactBits.push(escapeHtml(settings.email));

  const salesman = invoice.salesman?.trim();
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
    <div class="page">
      <div class="header">
        <div class="brand">
          ${logoUrl && a4.showLogo ? `<img class="logo" src="${escapeHtml(logoUrl)}" alt="" />` : ''}
          <h1>${escapeHtml(settings.companyName)}</h1>
          ${a4.showAddress && settings.address ? `<p>${multilineHtml(settings.address)}</p>` : ''}
          ${contactBits.length ? `<p>${contactBits.join(' · ')}</p>` : ''}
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
          <p><strong>Date:</strong> ${formatShopDate(invoice.createdAt, tpl.timezone, 'date')}</p>
          ${
            a4.showSalesman && salesman
              ? `<p><strong>Salesman:</strong> ${escapeHtml(salesman)}</p>`
              : ''
          }
          ${a4.showPayment ? paymentRowsHtml(invoice, sym, 'a4') : ''}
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

      <table>
        <thead>
          <tr>
            <th style="width:32px">#</th>
            <th>${lineLabel}</th>
            ${showBatch ? '<th style="width:88px">Batch</th><th style="width:88px">Expiry</th>' : ''}
            <th class="center" style="width:48px">Qty</th>
            <th class="num" style="width:90px">Price</th>
            ${showLineDisc ? '<th class="num" style="width:64px">Disc%</th>' : ''}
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
              <td class="num">${formatMoney(row.price, sym)}</td>
              ${
                showLineDisc
                  ? `<td class="num">${
                      row.discPercent != null && row.discPercent > 0
                        ? `${Number(row.discPercent).toFixed(2)}${
                            row.discAmount != null && row.discAmount > 0
                              ? `<div style="font-size:11px;color:#888">-${formatMoney(row.discAmount, sym)}</div>`
                              : ''
                          }`
                        : '—'
                    }</td>`
                  : ''
              }
              <td class="num">${formatMoney(row.amount, sym)}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>

      <div class="bottom">
        ${
          settings.footerText
            ? `<div class="notes"><h4>Notes</h4><p>${multilineHtml(settings.footerText)}</p></div>`
            : '<div></div>'
        }
        <div class="totals">
          <div class="totals-row"><span>Subtotal</span><span>${formatMoney(invoice.subtotal, sym)}</span></div>
          ${
            invoice.discount > 0
              ? `<div class="totals-row"><span>${escapeHtml(
                  showLineDisc
                    ? 'Discount (lines)'
                    : discountLabel(
                        tpl.discountMode,
                        discountPercentOfSubtotal(invoice.discount, invoice.subtotal)
                      )
                )}</span><span>-${formatMoney(invoice.discount, sym)}</span></div>`
              : ''
          }
          ${
            taxAmt > 0
              ? `<div class="totals-row"><span>${escapeHtml(taxLabel)}${
                  tpl.taxRatePercent > 0 ? ` (${tpl.taxRatePercent}%)` : ''
                }</span><span>${formatMoney(taxAmt, sym)}</span></div>`
              : ''
          }
          <div class="totals-row grand"><span>Total</span><span>${formatMoney(invoice.total, sym)}</span></div>
        </div>
      </div>

      ${settings.footerText ? '' : `<div class="footer">${escapeHtml(settings.companyName)}</div>`}
      <div class="branding">${escapeHtml(getEditionReceiptLine(tpl.shopType))}</div>
    </div>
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
  logoUrl?: string | null
): boolean {
  const html = renderA4InvoiceHtml(invoice, settings, logoUrl);
  return openPrintDocument(html, titleFromPrintHtml(html, `Invoice ${invoice.invoiceNumber}`));
}
