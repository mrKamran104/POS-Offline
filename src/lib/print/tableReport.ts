import { openPrintDocument, wrapPrintDocument, escapeHtml } from './utils';
import type { PrintPageOrientation } from './styles';
import { renderBarcodeSvgMarkup } from './barcode';
import {
  buildPrintFileTitle,
  PRINT_FILE_STEMS,
  titleFromPrintHtml,
} from './printFileTitle';
import { DEFAULT_TIMEZONE } from '@/lib/shopLocale';

export type { PrintPageOrientation };

export type SimpleReportColumn = {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  /** Relative width share (higher = more of leftover space). */
  weight?: number;
  /** Force content-width column (server layout). */
  hug?: boolean;
  /** Print emphasis (e.g. required qty). */
  emphasis?: 'danger';
};

export type SimpleReportSection = {
  title: string;
  /** Bold id (invoice # / bill # / return #). */
  titleLead?: string;
  /** Plain meta after the id (customer · payment · date). */
  titleRest?: string;
  columns: SimpleReportColumn[];
  rows: Record<string, string | number>[];
  totalsRow?: Record<string, string | number>;
  /** Multiple footer rows (Subtotal / Disc / Total). Takes precedence over totalsRow. */
  totalsRows?: Record<string, string | number>[];
};

export type ReportKpi = {
  label: string;
  value: string;
  /** Optional secondary line (e.g. vs prior period). */
  hint?: string;
};

export type SimpleA4TableOpts = {
  title: string;
  /** Compact period line shown in the header (preferred over stuffing dates into subtitle). */
  period?: string;
  subtitle?: string;
  /** Applied filter names only (no values). */
  filters?: string;
  shopName?: string;
  shopAddress?: string | null;
  shopPhone?: string | null;
  /** Optional shop logo (data URL or http). */
  logoUrl?: string | null;
  /** Small document class label, e.g. Management report. */
  documentLabel?: string;
  /** KPI strip under the header (professional summary). */
  kpis?: ReportKpi[];
  /** Optional heading above the primary table. */
  tableTitle?: string;
  columns: SimpleReportColumn[];
  rows: Record<string, string | number>[];
  /** Bold summary row keyed by column key (empty string for blank cells). */
  totalsRow?: Record<string, string | number>;
  totalsRows?: Record<string, string | number>[];
  sections?: SimpleReportSection[];
  footerNote?: string;
  /**
   * Bottom “Printed …” line.
   * Omit for default locale timestamp; pass `false` to hide (e.g. when subtitle already has As of).
   */
  printedAt?: string | false;
  /** Override Pascal file stem (defaults from title). */
  fileStem?: string;
  /** Optional id segment (invoice #, customer name, …). */
  fileId?: string;
  timezone?: string;
  /** Pharmacy / general — fallback shop title + receipt promo. */
  edition?: string;
  /** A4 page orientation (default portrait). */
  orientation?: PrintPageOrientation;
};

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
