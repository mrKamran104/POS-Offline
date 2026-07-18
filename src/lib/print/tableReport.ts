import { openPrintDocument, wrapPrintDocument, escapeHtml } from './utils';
import { A4_BASE_CSS } from './styles';

export type SimpleReportColumn = {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
};

export function printSimpleA4Table(opts: {
  title: string;
  subtitle?: string;
  shopName?: string;
  columns: SimpleReportColumn[];
  rows: Record<string, string | number>[];
  footerNote?: string;
}) {
  const head = opts.columns
    .map(
      (c) =>
        `<th style="text-align:${c.align || 'left'};padding:6px 8px;border-bottom:1px solid #ccc;font-size:11px;text-transform:uppercase">${escapeHtml(c.label)}</th>`
    )
    .join('');

  const body = opts.rows
    .map((row) => {
      const cells = opts.columns
        .map((c) => {
          const v = row[c.key];
          return `<td style="text-align:${c.align || 'left'};padding:5px 8px;border-bottom:1px solid #eee;font-size:12px">${escapeHtml(String(v ?? ''))}</td>`;
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  const html = wrapPrintDocument(
    opts.title,
    `
    <div style="margin-bottom:12px">
      <div style="font-size:18px;font-weight:700">${escapeHtml(opts.shopName || 'Payilo POS')}</div>
      <div style="font-size:14px;font-weight:600;margin-top:4px">${escapeHtml(opts.title)}</div>
      ${opts.subtitle ? `<div style="font-size:11px;color:#555;margin-top:2px">${escapeHtml(opts.subtitle)}</div>` : ''}
    </div>
    <table style="width:100%;border-collapse:collapse">
      <thead><tr>${head}</tr></thead>
      <tbody>${body || `<tr><td colspan="${opts.columns.length}" style="padding:12px;text-align:center;color:#888">No rows</td></tr>`}</tbody>
    </table>
    ${opts.footerNote ? `<p style="margin-top:12px;font-size:10px;color:#666">${escapeHtml(opts.footerNote)}</p>` : ''}
    <p style="margin-top:8px;font-size:10px;color:#999">Printed ${new Date().toLocaleString()}</p>
  `,
    A4_BASE_CSS
  );
  openPrintDocument(html, opts.title);
}

export function printThermalLabels(
  items: {
    name: string;
    sku?: string;
    barcode?: string;
    priceLabel: string;
  }[],
  shopName: string,
  paperWidth: '58mm' | '80mm' = '58mm'
) {
  const width = paperWidth === '58mm' ? '58mm' : '80mm';
  const blocks = items
    .map(
      (item) => `
    <div class="label">
      <div class="shop">${escapeHtml(shopName)}</div>
      <div class="name">${escapeHtml(item.name)}</div>
      <div class="code">${escapeHtml(item.barcode || item.sku || '')}</div>
      <div class="price">${escapeHtml(item.priceLabel)}</div>
    </div>`
    )
    .join('');

  const css = `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Segoe UI', Arial, sans-serif; width: ${width}; max-width: ${width}; margin: 0 auto; padding: 2mm; color: #111; }
    .label { border: 1px dashed #999; padding: 3mm 2mm; margin-bottom: 3mm; text-align: center; page-break-inside: avoid; }
    .shop { font-size: 9px; text-transform: uppercase; letter-spacing: 0.04em; color: #444; }
    .name { font-size: 12px; font-weight: 700; margin-top: 2px; }
    .code { font-size: 10px; font-family: monospace; margin-top: 2px; }
    .price { font-size: 14px; font-weight: 800; margin-top: 3px; }
    @media print { body { width: ${width}; } }
  `;
  openPrintDocument(wrapPrintDocument('Labels', blocks, css), 'Barcode Labels');
}
