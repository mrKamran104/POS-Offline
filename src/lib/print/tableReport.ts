import { openPrintDocument, wrapPrintDocument, escapeHtml } from './utils';
import { buildA4BaseCss, type PrintPageOrientation } from './styles';
import { a4FooterPromoMetaHtml } from './brandingFooter';
import { renderBarcodeSvgMarkup } from './barcode';
import {
  buildPrintFileTitle,
  humanTitleToFileStem,
  PRINT_FILE_STEMS,
  titleFromPrintHtml,
} from './printFileTitle';
import { getEditionShopFallback } from '@/lib/branding';
import { DEFAULT_TIMEZONE } from '@/lib/shopLocale';

export type { PrintPageOrientation };

export type SimpleReportColumn = {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
};

export type SimpleReportSection = {
  title: string;
  columns: SimpleReportColumn[];
  rows: Record<string, string | number>[];
  totalsRow?: Record<string, string | number>;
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

function renderTable(
  columns: SimpleReportColumn[],
  rows: Record<string, string | number>[],
  totalsRow?: Record<string, string | number>
): string {
  const head = columns
    .map((c) => `<th class="c-${c.align || 'left'}">${escapeHtml(c.label)}</th>`)
    .join('');

  const body = rows
    .map((row) => {
      const cells = columns
        .map((c) => {
          const v = row[c.key];
          return `<td class="c-${c.align || 'left'}">${escapeHtml(String(v ?? ''))}</td>`;
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  const totals =
    totalsRow && columns.length
      ? `<tr class="totals">${columns
          .map((c) => {
            const v = totalsRow[c.key];
            return `<td class="c-${c.align || 'left'}">${escapeHtml(
              v == null || v === '' ? '' : String(v)
            )}</td>`;
          })
          .join('')}</tr>`
      : '';

  return `
    <table class="rpt">
      <thead><tr>${head}</tr></thead>
      <tbody>${body || `<tr><td colspan="${columns.length}" class="empty">No rows</td></tr>`}${totals}</tbody>
    </table>`;
}

const REPORT_TABLE_CSS = `
  .rpt-doc {
    color: #111;
  }
  .rpt-head {
    border-bottom: 2px solid #111;
    padding-bottom: 10px;
    margin-bottom: 12px;
  }
  .rpt-head-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
  }
  .rpt-brand {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    min-width: 0;
    flex: 1;
  }
  .rpt-logo {
    max-height: 48px;
    max-width: 112px;
    object-fit: contain;
    flex-shrink: 0;
  }
  .rpt-shop {
    font-size: 16px;
    font-weight: 700;
    letter-spacing: 0.01em;
    line-height: 1.2;
  }
  .rpt-shop-meta {
    margin-top: 3px;
    font-size: 9.5px;
    line-height: 1.4;
    color: #444;
    white-space: pre-line;
  }
  .rpt-head-right {
    text-align: right;
    flex-shrink: 0;
    max-width: 46%;
  }
  .rpt-doc-label {
    font-size: 8.5px;
    font-weight: 650;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #666;
  }
  .rpt-title {
    margin-top: 2px;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: 0.02em;
    color: #111;
    line-height: 1.2;
  }
  .rpt-period {
    margin-top: 4px;
    font-size: 10.5px;
    font-weight: 600;
    color: #222;
  }
  .rpt-meta {
    margin-top: 3px;
    font-size: 9.5px;
    color: #555;
    line-height: 1.35;
  }
  .rpt-kpis {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
    gap: 6px;
    margin: 0 0 14px;
  }
  .rpt-kpi {
    border: 1px solid #d8d8d8;
    padding: 7px 8px 6px;
  }
  .rpt-kpi-label {
    font-size: 8px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #666;
  }
  .rpt-kpi-value {
    margin-top: 3px;
    font-size: 12.5px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 1.15;
  }
  .rpt-kpi-hint {
    margin-top: 2px;
    font-size: 8.5px;
    color: #666;
    line-height: 1.25;
  }
  .rpt-section-title {
    margin: 14px 0 5px;
    padding-bottom: 3px;
    border-bottom: 1px solid #bbb;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: #333;
  }
  .rpt-section-title:first-of-type { margin-top: 2px; }
  .rpt { width: 100%; border-collapse: collapse; margin-top: 2px; }
  .rpt th {
    text-align: left;
    padding: 5px 5px 6px;
    border-bottom: 1.5px solid #111;
    font-size: 8.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #333;
    background: transparent;
  }
  .rpt td {
    padding: 4.5px 5px;
    border-bottom: 1px solid #e8e8e8;
    font-size: 10.5px;
    vertical-align: top;
  }
  .rpt tr.totals td {
    border-top: 1.5px solid #111;
    border-bottom: 1.5px solid #111;
    font-weight: 700;
    background: transparent;
    padding-top: 6px;
    padding-bottom: 6px;
  }
  .rpt .c-right { text-align: right; font-variant-numeric: tabular-nums; }
  .rpt .c-center { text-align: center; }
  .rpt .c-left { text-align: left; }
  .rpt .empty { text-align: center; color: #888; padding: 18px 8px; }
  .rpt-foot {
    margin-top: 12px;
    padding-top: 6px;
    border-top: 1px solid #ccc;
    font-size: 9.5px;
    color: #444;
    line-height: 1.4;
  }
  .rpt-printed { margin-top: 8px; font-size: 8.5px; color: #999; }
`;

function renderKpis(kpis: ReportKpi[]): string {
  if (!kpis.length) return '';
  const cells = kpis
    .map(
      (k) => `
    <div class="rpt-kpi">
      <div class="rpt-kpi-label">${escapeHtml(k.label)}</div>
      <div class="rpt-kpi-value">${escapeHtml(k.value)}</div>
      ${k.hint ? `<div class="rpt-kpi-hint">${escapeHtml(k.hint)}</div>` : ''}
    </div>`
    )
    .join('');
  return `<div class="rpt-kpis">${cells}</div>`;
}

export function buildSimpleA4TableHtml(opts: SimpleA4TableOpts): string {
  const extraSections = (opts.sections || [])
    .map(
      (sec) => `
    <div class="rpt-section-title">${escapeHtml(sec.title)}</div>
    ${renderTable(sec.columns, sec.rows, sec.totalsRow)}`
    )
    .join('');

  const fileTitle = buildPrintFileTitle(opts.fileStem || humanTitleToFileStem(opts.title), {
    id: opts.fileId,
    timezone: opts.timezone || DEFAULT_TIMEZONE,
  });

  const logo = opts.logoUrl
    ? `<img class="rpt-logo" src="${escapeHtml(opts.logoUrl)}" alt="" />`
    : '';

  const addressParts = [opts.shopAddress, opts.shopPhone].filter(
    (x) => x != null && String(x).trim() !== ''
  );
  const shopMeta = addressParts.length
    ? `<div class="rpt-shop-meta">${escapeHtml(addressParts.map((x) => String(x).trim()).join('\n'))}</div>`
    : '';

  const periodLine = opts.period
    ? `<div class="rpt-period">${escapeHtml(opts.period)}</div>`
    : '';

  const tableHeading = opts.tableTitle
    ? `<div class="rpt-section-title">${escapeHtml(opts.tableTitle)}</div>`
    : '';

  return wrapPrintDocument(
    fileTitle,
    `
    <div class="rpt-doc">
      <div class="rpt-head">
        <div class="rpt-head-row">
          <div class="rpt-brand">
            ${logo}
            <div>
              <div class="rpt-shop">${escapeHtml(opts.shopName || getEditionShopFallback(opts.edition))}</div>
              ${shopMeta}
            </div>
          </div>
          <div class="rpt-head-right">
            ${opts.documentLabel ? `<div class="rpt-doc-label">${escapeHtml(opts.documentLabel)}</div>` : ''}
            <div class="rpt-title">${escapeHtml(opts.title)}</div>
            ${periodLine}
            ${opts.subtitle ? `<div class="rpt-meta">${escapeHtml(opts.subtitle)}</div>` : ''}
          </div>
        </div>
      </div>
      ${renderKpis(opts.kpis || [])}
      ${tableHeading}
      ${renderTable(opts.columns, opts.rows, opts.totalsRow)}
      ${extraSections}
      ${opts.footerNote ? `<div class="rpt-foot">${escapeHtml(opts.footerNote)}</div>` : ''}
      ${a4FooterPromoMetaHtml(opts.edition)}
      ${
        opts.printedAt === false
          ? ''
          : `<p class="rpt-printed">${escapeHtml(
              opts.printedAt || `Printed ${new Date().toLocaleString()}`
            )}</p>`
      }
    </div>
  `,
    `${buildA4BaseCss(opts.orientation || 'portrait')}\n${REPORT_TABLE_CSS}`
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
