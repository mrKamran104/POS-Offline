import { format } from 'date-fns';
import { Invoice, InvoiceSettings } from '@/types/pos';
import { mergePrintTemplate } from './types';
import { escapeHtml, formatMoney, multilineHtml, openPrintDocument, wrapPrintDocument } from './utils';

const A4_CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; padding: 32px 40px; color: #111; max-width: 210mm; margin: 0 auto; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111; padding-bottom: 20px; margin-bottom: 24px; }
  .brand h1 { font-size: 26px; margin-bottom: 6px; }
  .brand p { font-size: 13px; color: #444; line-height: 1.5; }
  .logo { max-height: 64px; max-width: 180px; object-fit: contain; margin-bottom: 8px; }
  .doc-title { font-size: 22px; font-weight: 700; text-align: right; letter-spacing: 1px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 24px; }
  .meta-box { background: #f8f8f8; border-radius: 8px; padding: 14px 16px; }
  .meta-box h3 { font-size: 11px; text-transform: uppercase; color: #666; margin-bottom: 8px; letter-spacing: 0.5px; }
  .meta-box p { font-size: 14px; margin: 3px 0; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }
  th { text-align: left; padding: 10px 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 2px solid #111; }
  th.num, td.num { text-align: right; }
  th.center, td.center { text-align: center; }
  td { padding: 10px 8px; border-bottom: 1px solid #e5e5e5; font-size: 14px; }
  .totals { display: flex; justify-content: flex-end; margin-bottom: 32px; }
  .totals-box { width: 280px; }
  .totals-row { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #ddd; font-size: 14px; }
  .totals-row.discount { color: #b91c1c; }
  .totals-row.grand { font-size: 18px; font-weight: 700; border-top: 2px solid #111; border-bottom: none; padding-top: 12px; margin-top: 4px; }
  .footer { text-align: center; font-size: 13px; color: #555; border-top: 1px solid #ddd; padding-top: 16px; margin-top: 24px; line-height: 1.6; }
  @media print {
    body { padding: 16mm; }
    @page { size: A4; margin: 12mm; }
  }
`;

export function renderA4InvoiceHtml(
  invoice: Invoice,
  settings: InvoiceSettings,
  logoUrl?: string | null
): string {
  const tpl = mergePrintTemplate(settings.templateConfig);
  const sym = tpl.currencySymbol;

  const body = `
    <div class="header">
      <div class="brand">
        ${logoUrl && tpl.a4.showLogo ? `<img class="logo" src="${escapeHtml(logoUrl)}" alt="" />` : ''}
        <h1>${escapeHtml(settings.companyName)}</h1>
        ${settings.address ? `<p>${multilineHtml(settings.address)}</p>` : ''}
        <p>
          ${settings.phone ? `Tel: ${escapeHtml(settings.phone)}` : ''}
          ${settings.phone && settings.email ? ' · ' : ''}
          ${settings.email ? escapeHtml(settings.email) : ''}
        </p>
      </div>
      <div class="doc-title">${escapeHtml(tpl.a4.invoiceTitle)}</div>
    </div>

    <div class="meta">
      <div class="meta-box">
        <h3>Invoice Details</h3>
        <p><strong>No:</strong> ${escapeHtml(invoice.invoiceNumber)}</p>
        <p><strong>Date:</strong> ${format(new Date(invoice.createdAt), 'PPP')}</p>
        <p><strong>Time:</strong> ${format(new Date(invoice.createdAt), 'p')}</p>
      </div>
      <div class="meta-box">
        <h3>Bill To</h3>
        <p><strong>${escapeHtml(invoice.customerName)}</strong></p>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Item</th>
          <th class="center">Qty</th>
          <th class="num">Unit Price</th>
          <th class="num">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${invoice.items
          .map(
            (item, i) => `
          <tr>
            <td>${i + 1}</td>
            <td>${escapeHtml(item.productName)}</td>
            <td class="center">${item.quantity}</td>
            <td class="num">${formatMoney(item.sellingPrice, sym)}</td>
            <td class="num">${formatMoney(item.total, sym)}</td>
          </tr>`
          )
          .join('')}
      </tbody>
    </table>

    <div class="totals">
      <div class="totals-box">
        <div class="totals-row"><span>Subtotal</span><span>${formatMoney(invoice.subtotal, sym)}</span></div>
        ${
          invoice.discount > 0
            ? `<div class="totals-row discount"><span>Discount</span><span>-${formatMoney(invoice.discount, sym)}</span></div>`
            : ''
        }
        <div class="totals-row grand"><span>Total</span><span>${formatMoney(invoice.total, sym)}</span></div>
      </div>
    </div>

    ${settings.footerText ? `<div class="footer">${multilineHtml(settings.footerText)}</div>` : ''}
  `;

  return wrapPrintDocument(`Invoice ${invoice.invoiceNumber}`, body, A4_CSS);
}

export function printA4Invoice(
  invoice: Invoice,
  settings: InvoiceSettings,
  logoUrl?: string | null
) {
  openPrintDocument(renderA4InvoiceHtml(invoice, settings, logoUrl), `Invoice ${invoice.invoiceNumber}`);
}
