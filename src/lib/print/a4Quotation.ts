import type { InvoiceSettings, Quotation } from '@/types/pos';
import { formatShopDate } from '@/lib/shopLocale';
import { a4FooterPromoMetaHtml } from './brandingFooter';
import { mergePrintTemplate } from './types';
import { A4_INVOICE_CSS } from './a4Invoice';
import { escapeHtml, formatPlainAmount, multilineHtml, openPrintDocument, wrapPrintDocument } from './utils';
import { saleTaxCaption } from '@/lib/tax';
import { productLineLabel } from '@/lib/shopType';
import { formatSaleQtyLabel } from '@/lib/looseStock';
import { formatPosSaleQtyLabel, isPharmacyPos } from '@/lib/posPharmacy';
import { stripSaleNoteMeta } from '@/lib/paymentSplit';
import { buildPrintFileTitle, titleFromPrintHtml } from './printFileTitle';

export function renderA4QuotationHtml(
  quote: Quotation,
  settings: InvoiceSettings,
  logoUrl?: string | null
): string {
  const tpl = mergePrintTemplate(settings.templateConfig);
  const a4 = tpl.a4;
  const taxAmt = Number(quote.tax) || 0;
  const taxLabel = tpl.taxLabel || 'VAT';
  const pharmacyUx = isPharmacyPos(tpl.shopType);
  const lineLabel = productLineLabel(tpl.shopType);
  const notes = stripSaleNoteMeta(quote.notes).trim();

  const contactBits: string[] = [];
  if (a4.showPhone && settings.phone) contactBits.push(`Tel: ${escapeHtml(settings.phone)}`);
  if (a4.showEmail && settings.email) contactBits.push(escapeHtml(settings.email));

  const rows = (quote.items || []).map((item, index) => {
    const lineGross = lineGrossAmount(item);
    const lineDisc = resolveLineDiscount(lineGross, {
      discountPercent: item.discountPercent,
      discount: item.discount,
    }).discount;
    const discPct =
      Number(item.discountPercent) > 0
        ? Number(item.discountPercent)
        : lineGross > 0 && lineDisc > 0.001
          ? Math.round((lineDisc / lineGross) * 10000) / 100
          : 0;
    const unitSuffix =
      item.saleUnit === 'loose' ? ' (Loose)' : item.saleUnit === 'strip' ? ' (Pack)' : '';
    const qty =
      item.saleUnit && item.unitsPerPack
        ? pharmacyUx
          ? formatPosSaleQtyLabel(item.quantity, item.saleUnit, item.unitsPerPack)
          : formatSaleQtyLabel(item.quantity, item.saleUnit, item.unitsPerPack)
        : String(item.quantity);
    return {
      index: index + 1,
      name: `${item.productName || '—'}${unitSuffix}`,
      qty,
      price: item.sellingPrice,
      discPct,
      discAmt: lineDisc,
      amount: lineNetAmount(item),
    };
  });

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
          <div class="doc-title">QUOTATION</div>
          <div class="doc-no">${escapeHtml(quote.quotationNumber)}</div>
        </div>
      </div>

      <div class="meta">
        <div>
          <h3>Quote Details</h3>
          <p><strong>No:</strong> ${escapeHtml(quote.quotationNumber)}</p>
          <p><strong>Date:</strong> ${formatShopDate(quote.createdAt, tpl.timezone, 'long')}</p>
          <p><strong>Status:</strong> ${escapeHtml(String(quote.status || 'open'))}</p>
        </div>
        <div>
          <h3>Bill To</h3>
          ${
            a4.showCustomer
              ? `<p><strong>${escapeHtml(quote.customerName)}</strong></p>`
              : '<p><strong>Customer</strong></p>'
          }
          ${notes ? `<p>${escapeHtml(notes)}</p>` : ''}
          <p>This is an estimate — not a tax invoice.</p>
        </div>
      </div>

      <table class="rpt">
        <thead>
          <tr>
            <th style="width:32px">#</th>
            <th>${escapeHtml(lineLabel)}</th>
            <th class="center" style="width:56px">Qty</th>
            <th class="num" style="width:80px">Rate</th>
            <th class="num" style="width:64px">Disc%</th>
            <th class="num" style="width:80px">DiscAmnt</th>
            <th class="num" style="width:90px">Total</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (row) => `
            <tr>
              <td>${row.index}</td>
              <td>${escapeHtml(row.name)}</td>
              <td class="center">${escapeHtml(row.qty)}</td>
              <td class="num">${formatPlainAmount(row.price)}</td>
              <td class="num">${row.discPct > 0 ? `${row.discPct.toFixed(2)}%` : '—'}</td>
              <td class="num">${row.discAmt > 0.001 ? formatPlainAmount(row.discAmt) : '—'}</td>
              <td class="num">${formatPlainAmount(row.amount)}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>

      <div class="bottom">
        <div></div>
        <div class="totals">
          <div class="totals-row subtotal"><span>Subtotal</span><span>${formatPlainAmount(quote.subtotal)}</span></div>
          ${
            quote.discount > 0.001
              ? `<div class="totals-row"><span>Discount</span><span>-${formatPlainAmount(quote.discount)}</span></div>`
              : ''
          }
          ${
            taxAmt > 0
              ? `<div class="totals-row"><span>${escapeHtml(
                  saleTaxCaption(taxLabel, {
                    shopRate: tpl.taxRatePercent,
                    inclusive: tpl.taxInclusive,
                    items: quote.items,
                  })
                )}</span><span>${formatPlainAmount(taxAmt)}</span></div>`
              : ''
          }
          <div class="totals-row grand"><span>Total</span><span>${formatPlainAmount(quote.total)}</span></div>
        </div>
      </div>

      ${
        settings.footerText?.trim()
          ? `<div class="footer">${multilineHtml(settings.footerText.trim())}</div>`
          : ''
      }
    </div>
    ${a4FooterPromoMetaHtml(tpl.shopType, 'a4')}
  `;

  const fileTitle = buildPrintFileTitle('Quotation', {
    id: quote.quotationNumber,
    timezone: tpl.timezone,
  });

  return wrapPrintDocument(fileTitle, body, A4_INVOICE_CSS);
}

export function printA4Quotation(
  quote: Quotation,
  settings: InvoiceSettings,
  logoUrl?: string | null
): boolean {
  const html = renderA4QuotationHtml(quote, settings, logoUrl);
  return openPrintDocument(html, titleFromPrintHtml(html, `Quotation ${quote.quotationNumber}`));
}
