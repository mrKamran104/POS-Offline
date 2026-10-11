import { renderReport } from '../services/jsreportService.js';
import { layoutTable } from '../reports/columnLayout.js';

function normalizeColumns(columns) {
  if (!Array.isArray(columns)) return [];
  return columns.map((c) => ({
    key: String(c.key || ''),
    label: String(c.label || ''),
    align: c.align === 'right' || c.align === 'center' ? c.align : 'left',
    kind:
      c.kind === 'text' || c.kind === 'number' || c.kind === 'date' || c.kind === 'serial'
        ? c.kind
        : undefined,
    hug: c.hug === true ? true : c.hug === false ? false : undefined,
    emphasis: c.emphasis === 'danger' ? 'danger' : '',
  }));
}

function normalizeRows(rows, columns) {
  if (!Array.isArray(rows)) return [];
  const keys = columns.map((c) => c.key);
  return rows.map((row) => {
    const out = {};
    for (const key of keys) {
      const v = row?.[key];
      out[key] = v == null || v === '' ? '' : String(v);
    }
    return out;
  });
}

function normalizeTotalsRow(totalsRow, columns) {
  if (!totalsRow || !columns.length) return null;
  const out = {};
  for (const c of columns) {
    const v = totalsRow[c.key];
    out[c.key] = v == null ? '' : String(v);
  }
  return out;
}

function decorateTotalsRows(rawList, columns) {
  if (!Array.isArray(rawList) || !rawList.length) return [];
  return rawList
    .map((row) => normalizeTotalsRow(row, columns))
    .filter(Boolean)
    .map((cells, i, arr) => ({
      ...cells,
      _start: i === 0,
      _grand: i === arr.length - 1,
    }));
}

function collectTotalsRows(source, columns) {
  if (Array.isArray(source?.totalsRows) && source.totalsRows.length) {
    return decorateTotalsRows(source.totalsRows, columns);
  }
  if (source?.totalsRow) return decorateTotalsRows([source.totalsRow], columns);
  return [];
}

function layoutSection(section) {
  const rawColumns = normalizeColumns(section?.columns);
  const rows = normalizeRows(section?.rows, rawColumns);
  const totalsRows = collectTotalsRows(section, rawColumns);
  const totalsRow = totalsRows[totalsRows.length - 1] || null;
  const { columns, colgroup, dense, crowded, headerWrap, hug } = layoutTable(rawColumns, rows, totalsRow);
  return {
    title: String(section?.title || ''),
    titleLead: section?.titleLead ? String(section.titleLead) : '',
    titleRest: section?.titleRest ? String(section.titleRest) : '',
    columns,
    rows,
    totalsRow,
    totalsRows,
    colgroup,
    dense,
    crowded,
    headerWrap,
    hug,
  };
}

export function registerReportJsreportRoutes(app, { attachUser }) {
  app.post('/api/reports/jsreport/render', attachUser, async (req, res) => {
    try {
      const body = req.body || {};
      const recipe = body.recipe === 'chrome-pdf' ? 'chrome-pdf' : 'html';
      const orientation = body.orientation === 'landscape' ? 'landscape' : 'portrait';
      const template = body.template || 'table-report';
      const data = body.data || {};

      const rawColumns = normalizeColumns(data.columns);
      const rows = normalizeRows(data.rows, rawColumns);
      const totalsRows = collectTotalsRows(data, rawColumns);
      const totalsRow = totalsRows[totalsRows.length - 1] || null;
      const mainLayout = layoutTable(rawColumns, rows, totalsRow);

      const payload = {
        title: String(data.title || 'Report'),
        fileTitle: data.fileTitle ? String(data.fileTitle) : '',
        period: data.period ? String(data.period) : '',
        subtitle: data.subtitle ? String(data.subtitle) : '',
        filters: data.filters ? String(data.filters) : '',
        shopName: String(data.shopName || 'Shop'),
        shopAddress: data.shopAddress ? String(data.shopAddress).trim() : '',
        shopPhone: data.shopPhone ? String(data.shopPhone).trim() : '',
        shopEmail: data.shopEmail ? String(data.shopEmail).trim() : '',
        // Only allow same-origin uploaded logo or safe data URLs (block SSRF via chrome-pdf).
        logoUrl: (() => {
          const raw = data.logoUrl ? String(data.logoUrl).trim() : '';
          if (!raw) return '';
          if (raw.startsWith('data:image/')) return raw.slice(0, 800_000);
          if (raw === '/api/settings/about/logo' || raw.startsWith('/api/settings/about/logo?')) {
            return raw.split('?')[0];
          }
          return '';
        })(),
        promo: data.promo ? String(data.promo) : '',
        printedAt: data.printedAt ? String(data.printedAt) : '',
        tableTitle: data.tableTitle ? String(data.tableTitle) : '',
        footerNote: data.footerNote ? String(data.footerNote) : '',
        colgroup: mainLayout.colgroup,
        dense: mainLayout.dense,
        crowded: mainLayout.crowded,
        headerWrap: mainLayout.headerWrap,
        hug: mainLayout.hug,
        kpis: Array.isArray(data.kpis)
          ? data.kpis.map((k) => ({
              label: String(k.label || ''),
              value: String(k.value ?? ''),
              hint: k.hint ? String(k.hint) : '',
            }))
          : [],
        columns: mainLayout.columns,
        rows,
        totalsRow,
        totalsRows,
        sections: Array.isArray(data.sections) ? data.sections.map(layoutSection) : [],
      };

      const result = await renderReport({
        template,
        data: payload,
        recipe,
        orientation,
      });

      if (recipe === 'chrome-pdf') {
        const pdfName = String(payload.fileTitle || payload.title || 'report')
          // eslint-disable-next-line no-control-regex -- strip ASCII controls from PDF filename
          .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
          .replace(/\s+/g, '-')
          .replace(/-+/g, '-')
          .replace(/^-|-$/g, '') || 'report';
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${pdfName}.pdf"`);
        return res.send(result.pdf);
      }

      res.json({ html: result.html });
    } catch (error) {
      console.error('[jsreport]', error);
      res.status(500).json({ error: error.message || 'Report render failed' });
    }
  });
}
