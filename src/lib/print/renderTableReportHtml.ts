import type { PrintPageOrientation } from './styles';
import { escapeHtml } from './utils';
import { layoutTable, type LayoutColumn } from './tableReportLayout';
import type { JsreportColumn, JsreportSection, JsreportTablePayload } from '@/lib/reportJsreport';
import reportBaseCss from '../../../backend/reports/reportBase.css?raw';
import reportTableCss from '../../../backend/reports/reportTable.css?raw';

function reportStyles(orientation: PrintPageOrientation) {
  const landscape = orientation === 'landscape';
  const widthMm = landscape ? '297mm' : '210mm';
  const minHeightMm = landscape ? '210mm' : '297mm';
  const pageSize = landscape ? 'A4 landscape' : 'A4';
  const oriented = String(reportBaseCss)
    .replaceAll('__PAGE_WIDTH__', widthMm)
    .replaceAll('__PAGE_MIN_HEIGHT__', minHeightMm)
    .replaceAll('__PAGE_SIZE__', pageSize);
  return `${oriented}\n${reportTableCss}`;
}

function cellClass(col: LayoutColumn) {
  const parts = [`col-${col.kind}`, `c-${col.align}`];
  if (col.nowrap) parts.push('col-nowrap');
  if (col.emphasis) parts.push(`c-${col.emphasis}`);
  return parts.join(' ');
}

function cellValue(row: Record<string, string | number> | undefined, key: string) {
  const v = row?.[key];
  if (v == null || v === '') return '';
  return escapeHtml(String(v));
}

function normalizeRow(row: Record<string, string | number> | undefined, keys: string[]) {
  const out: Record<string, string> = {};
  for (const key of keys) {
    const v = row?.[key];
    out[key] = v == null || v === '' ? '' : String(v);
  }
  return out;
}

function decorateTotals(
  source: JsreportSection | JsreportTablePayload,
  columns: LayoutColumn[]
) {
  const keys = columns.map((c) => c.key);
  const rawList = Array.isArray(source.totalsRows) && source.totalsRows.length
    ? source.totalsRows
    : source.totalsRow
      ? [source.totalsRow]
      : [];
  return rawList.map((row, i, arr) => ({
    ...normalizeRow(row, keys),
    _start: i === 0,
    _grand: i === arr.length - 1,
  }));
}

function tableClass(layout: { dense: boolean; crowded: boolean; headerWrap: boolean }) {
  return [
    'rpt',
    layout.dense ? 'rpt-dense' : '',
    layout.crowded ? 'rpt-crowded' : '',
    layout.headerWrap ? 'rpt-head-wrap' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

function renderTable(
  columns: LayoutColumn[],
  rows: Record<string, string>[],
  totalsRows: Array<Record<string, string> & { _start?: boolean; _grand?: boolean }>,
  layout: { colgroup: string; dense: boolean; crowded: boolean; headerWrap: boolean },
  sectionKey = ''
) {
  if (!columns.length) return '';
  const head = columns
    .map((c) => `<th class="${cellClass(c)}">${escapeHtml(c.label)}</th>`)
    .join('');
  const body = rows
    .map((row) => {
      const tds = columns.map((c) => `<td class="${cellClass(c)}">${cellValue(row, c.key)}</td>`).join('');
      return `<tr>${tds}</tr>`;
    })
    .join('');
  const totals = totalsRows
    .map((row) => {
      const cls = `totals${row._start ? ' totals-start' : ''}${row._grand ? ' totals-grand' : ''}`;
      const tds = columns.map((c) => `<td class="${cellClass(c)}">${cellValue(row, c.key)}</td>`).join('');
      return `<tr class="${cls}">${tds}</tr>`;
    })
    .join('');
  const keyAttr = sectionKey ? ` data-section="${escapeHtml(sectionKey)}"` : '';
  return `<table class="${tableClass(layout)}"${keyAttr}>${layout.colgroup}<thead><tr>${head}</tr></thead><tbody>${body}${totals}</tbody></table>`;
}

function layoutPayloadColumns(columns: JsreportColumn[], rows: Record<string, string | number>[], totals: Record<string, string | number> | undefined) {
  const raw = (columns || []).map((c) => ({
    key: String(c.key || ''),
    label: String(c.label || ''),
    align: c.align,
    kind: c.kind,
    hug: c.hug,
    emphasis: c.emphasis,
  }));
  const keys = raw.map((c) => c.key);
  const normRows = (rows || []).map((r) => normalizeRow(r, keys));
  const totalsRow = totals ? normalizeRow(totals, keys) : null;
  return { ...layoutTable(raw, normRows, totalsRow), rows: normRows };
}

export function renderTableReportHtml(
  data: JsreportTablePayload,
  orientation: PrintPageOrientation = 'portrait'
): string {
  const styles = reportStyles(orientation);
  const title = String(data.title || 'Report');
  const fileTitle = escapeHtml(data.fileTitle || title);
  const kpis = Array.isArray(data.kpis) ? data.kpis : [];
  const main = layoutPayloadColumns(data.columns || [], data.rows || [], data.totalsRows?.[data.totalsRows.length - 1] || data.totalsRow);
  const totalsRows = decorateTotals(data, main.columns);

  const sectionsHtml = (data.sections || [])
    .map((section) => {
      const laid = layoutPayloadColumns(section.columns || [], section.rows || [], section.totalsRows?.[section.totalsRows.length - 1] || section.totalsRow);
      const secTotals = decorateTotals(section, laid.columns);
      const heading =
        section.titleLead
          ? `<div class="rpt-section-title"><span class="rpt-section-id">${escapeHtml(section.titleLead)}</span>${
              section.titleRest ? `<span class="rpt-section-meta"> · ${escapeHtml(section.titleRest)}</span>` : ''
            }</div>`
          : `<div class="rpt-section-title">${escapeHtml(section.title || '')}</div>`;
      const sectionKey = String(section.titleLead || section.title || '').trim();
      return `<div class="rpt-section">${heading}${renderTable(laid.columns, laid.rows, secTotals, laid, sectionKey)}</div>`;
    })
    .join('');

  const promoAttr = data.promo ? ` data-promo="${escapeHtml(data.promo)}"` : '';
  const logo = data.logoUrl
    ? `<div class="rpt-logo-slot"><img class="rpt-logo" src="${escapeHtml(data.logoUrl)}" alt="" /></div>`
    : '';
  const addr = data.shopAddress ? `<div class="rpt-shop-address">${escapeHtml(String(data.shopAddress))}</div>` : '';
  const contactBits = [
    data.shopPhone ? `<span class="rpt-shop-phone">Tel: ${escapeHtml(String(data.shopPhone))}</span>` : '',
    data.shopEmail ? `<span class="rpt-shop-email">${escapeHtml(String(data.shopEmail))}</span>` : '',
  ].filter(Boolean);
  const contact = contactBits.length
    ? `<div class="rpt-shop-contact">${contactBits.join('<span class="rpt-shop-contact-sep"> · </span>')}</div>`
    : '';
  const printed = data.printedAt
    ? `<div class="rpt-head-right"><div class="rpt-print-label">Print Date/Time</div><div class="rpt-print-at">${escapeHtml(data.printedAt)}</div></div>`
    : '';
  const period = data.period ? `<span class="rpt-period"> · ${escapeHtml(data.period)}</span>` : '';
  const filters = data.filters
    ? `<div class="rpt-filters"><span class="rpt-filters-label">Filters:</span> ${escapeHtml(data.filters)}</div>`
    : '';
  const subtitle = data.subtitle ? `<div class="rpt-meta">${escapeHtml(data.subtitle)}</div>` : '';
  const kpiHtml = kpis.length
    ? `<div class="rpt-kpis">${kpis
        .map(
          (k) =>
            `<div class="rpt-kpi"><span class="rpt-kpi-label">${escapeHtml(k.label)}</span><span class="rpt-kpi-value">${escapeHtml(String(k.value ?? ''))}</span>${
              k.hint ? `<span class="rpt-kpi-hint">${escapeHtml(k.hint)}</span>` : ''
            }</div>`
        )
        .join('')}</div>`
    : '';
  const tableTitle = data.tableTitle ? `<div class="rpt-section-title">${escapeHtml(data.tableTitle)}</div>` : '';
  const mainTable = renderTable(main.columns, main.rows, totalsRows, main);
  const footer = data.footerNote ? `<div class="rpt-foot">${escapeHtml(data.footerNote)}</div>` : '';

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${fileTitle}</title>
  <style>${styles}</style>
</head>
<body${promoAttr}>
  <div class="rpt-doc">
    <div class="rpt-head">
      <div class="rpt-head-row">
        <div class="rpt-brand">
          ${logo}
          <div class="rpt-brand-text">
            <div class="rpt-shop">${escapeHtml(data.shopName || 'Shop')}</div>
            ${addr}${contact}
          </div>
        </div>
        ${printed}
      </div>
      <div class="rpt-head-doc${kpis.length ? '' : ' rpt-head-doc-end'}">
        <div class="rpt-title">${escapeHtml(title)}${period}</div>
        ${filters}${subtitle}
      </div>
      ${kpiHtml}
    </div>
    ${tableTitle}
    ${mainTable}
    ${sectionsHtml}
    ${footer}
  </div>
</body>
</html>`;
}
