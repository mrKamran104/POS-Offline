import { openPrintDocument, wrapPrintDocument, escapeHtml } from './utils';
import { A4_BASE_CSS } from './styles';
import { dualPrintFooterHtml, DEFAULT_COMPUTER_GENERATED } from './brandingFooter';
import { renderBarcodeSvgMarkup } from './barcode';
import {
  buildPrintFileTitle,
  humanTitleToFileStem,
  PRINT_FILE_STEMS,
  titleFromPrintHtml,
} from './printFileTitle';
import { getEditionShopFallback } from '@/lib/branding';
import { DEFAULT_TIMEZONE } from '@/lib/shopLocale';

export type SimpleReportColumn = {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
};

export type SimpleReportSection = {
  title: string;
  columns: SimpleReportColumn[];
  rows: Record<string, string | number>[];
};

export type SimpleA4TableOpts = {
  title: string;
  subtitle?: string;
  shopName?: string;
  columns: SimpleReportColumn[];
  rows: Record<string, string | number>[];
  sections?: SimpleReportSection[];
  footerNote?: string;
  /** Override Pascal file stem (defaults from title). */
  fileStem?: string;
  /** Optional id segment (invoice #, customer name, …). */
  fileId?: string;
  timezone?: string;
  /** Pharmacy / general — fallback shop title + receipt promo. */
  edition?: string;
};

function renderTable(columns: SimpleReportColumn[], rows: Record<string, string | number>[]): string {
  const head = columns
    .map(
      (c) =>
        `<th style="text-align:${c.align || 'left'};padding:6px 8px;border-bottom:1px solid #ccc;font-size:11px;text-transform:uppercase">${escapeHtml(c.label)}</th>`
    )
    .join('');

  const body = rows
    .map((row) => {
      const cells = columns
        .map((c) => {
          const v = row[c.key];
          return `<td style="text-align:${c.align || 'left'};padding:5px 8px;border-bottom:1px solid #eee;font-size:12px">${escapeHtml(String(v ?? ''))}</td>`;
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  return `
    <table style="width:100%;border-collapse:collapse">
      <thead><tr>${head}</tr></thead>
      <tbody>${body || `<tr><td colspan="${columns.length}" style="padding:12px;text-align:center;color:#888">No rows</td></tr>`}</tbody>
    </table>`;
}

export function buildSimpleA4TableHtml(opts: SimpleA4TableOpts): string {
  const extraSections = (opts.sections || [])
    .map(
      (sec) => `
    <div style="margin-top:18px">
      <div style="font-size:12px;font-weight:700;margin-bottom:6px">${escapeHtml(sec.title)}</div>
      ${renderTable(sec.columns, sec.rows)}
    </div>`
    )
    .join('');

  const fileTitle = buildPrintFileTitle(opts.fileStem || humanTitleToFileStem(opts.title), {
    id: opts.fileId,
    timezone: opts.timezone || DEFAULT_TIMEZONE,
  });

  return wrapPrintDocument(
    fileTitle,
    `
    <div style="margin-bottom:12px">
      <div style="font-size:18px;font-weight:700">${escapeHtml(opts.shopName || getEditionShopFallback(opts.edition))}</div>
      <div style="font-size:14px;font-weight:600;margin-top:4px">${escapeHtml(opts.title)}</div>
      ${opts.subtitle ? `<div style="font-size:11px;color:#555;margin-top:2px">${escapeHtml(opts.subtitle)}</div>` : ''}
    </div>
    ${renderTable(opts.columns, opts.rows)}
    ${extraSections}
    ${opts.footerNote ? `<p style="margin-top:12px;font-size:10px;color:#666">${escapeHtml(opts.footerNote)}</p>` : ''}
    ${dualPrintFooterHtml(DEFAULT_COMPUTER_GENERATED, opts.edition)}
    <p style="margin-top:6px;font-size:10px;color:#999">Printed ${new Date().toLocaleString()}</p>
  `,
    A4_BASE_CSS
  );
}

export function printSimpleA4Table(opts: SimpleA4TableOpts) {
  const html = buildSimpleA4TableHtml(opts);
  openPrintDocument(html, titleFromPrintHtml(html, opts.title));
}

export type ThermalLabelItem = {
  name: string;
  sku?: string;
  barcode?: string;
  priceLabel: string;
  genericName?: string;
  packSize?: string;
  batchNo?: string;
  expiryLabel?: string;
};

export function buildThermalLabelsHtml(
  items: ThermalLabelItem[],
  shopName: string,
  paperWidth: '58mm' | '80mm' = '58mm'
): string {
  const width = paperWidth === '58mm' ? '58mm' : '80mm';
  const blocks = items
    .map((item) => {
      const rawCode = String(item.barcode || item.sku || '').trim();
      const codeValue = rawCode
        ? rawCode.length > 48
          ? rawCode.slice(0, 48)
          : rawCode
        : '';
      const barcodeSvg = codeValue
        ? renderBarcodeSvgMarkup(codeValue, {
            height: paperWidth === '58mm' ? 26 : 34,
          })
        : '';
      const codeBlock = !codeValue
        ? `<div class="code">NO CODE</div>`
        : barcodeSvg
          ? `<div class="barcode">${barcodeSvg}</div>`
          : `<div class="code">${escapeHtml(codeValue)}</div>`;
      const generic = String(item.genericName || '').trim();
      const pack = String(item.packSize || '').trim();
      const saltPack =
        generic && pack ? `${generic} · ${pack}` : generic || pack || '';
      const batch = String(item.batchNo || '').trim();
      const exp = String(item.expiryLabel || '').trim();
      const batchExpParts = [
        batch ? `Batch ${batch}` : '',
        exp ? `Exp ${exp}` : '',
      ].filter(Boolean);
      const batchExp = batchExpParts.join(' · ');
      return `
    <div class="label">
      <div class="shop">${escapeHtml(shopName)}</div>
      <div class="name">${escapeHtml(item.name)}</div>
      ${saltPack ? `<div class="meta">${escapeHtml(saltPack)}</div>` : ''}
      ${codeBlock}
      ${batchExp ? `<div class="meta">${escapeHtml(batchExp)}</div>` : ''}
      <div class="price">${escapeHtml(item.priceLabel)}</div>
    </div>`;
    })
    .join('');

  const css = `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Segoe UI', Arial, sans-serif; width: ${width}; max-width: ${width}; margin: 0 auto; padding: 1.5mm; color: #111; }
    .label { border: 1px dashed #999; padding: 2mm 1.5mm; margin-bottom: 2mm; text-align: center; page-break-inside: avoid; }
    .shop { font-size: 8px; text-transform: uppercase; letter-spacing: 0.04em; color: #444; }
    .name { font-size: 11px; font-weight: 700; margin-top: 1px; line-height: 1.15; }
    .meta { font-size: 9px; color: #333; margin-top: 1px; line-height: 1.2; }
    .code { font-size: 9px; font-family: monospace; margin-top: 1px; }
    .barcode { margin-top: 1px; }
    .barcode svg { max-width: 100%; height: auto; }
    .price { font-size: 14px; font-weight: 800; margin-top: 2px; }
    @media print { body { width: ${width}; } }
  `;
  return wrapPrintDocument(
    buildPrintFileTitle(PRINT_FILE_STEMS.shelfLabels, { timezone: DEFAULT_TIMEZONE }),
    blocks,
    css
  );
}

export function printThermalLabels(
  items: ThermalLabelItem[],
  shopName: string,
  paperWidth: '58mm' | '80mm' = '58mm'
) {
  const html = buildThermalLabelsHtml(items, shopName, paperWidth);
  openPrintDocument(html, titleFromPrintHtml(html, PRINT_FILE_STEMS.shelfLabels));
}
