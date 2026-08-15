import {
  A4_PAGE_FOOT_CLASS,
  a4PageSizePx,
  type PrintPageOrientation,
} from './styles';

const FOOTER_BAR_PX = 22;
/** Gap between last content and the footer rule (matches header spacing). */
const CONTENT_FOOTER_GAP_PX = 10;
const TOP_MARGIN_MM = 12;
const BOTTOM_MARGIN_MM = 6;

/** Gray gap between preview page sheets (screen only). */
const A4_PREVIEW_GAP_PX = 14;
const A4_PREVIEW_SHEET_CLASS = 'a4-preview-sheet';
const A4_PREVIEW_GAP_CLASS = 'a4-preview-gap';

function marginPx(mm: number): number {
  return Math.round((mm / 25.4) * 96);
}

const TOP_PADDING_PX = marginPx(TOP_MARGIN_MM);
const BOTTOM_PADDING_PX = marginPx(BOTTOM_MARGIN_MM);
const DEFAULT_ROW_PX = 26;

function estimatePagesFromNaturalHeight(
  naturalHeightPx: number,
  pageHeightPx: number
): number {
  if (naturalHeightPx <= 0 || pageHeightPx <= 0) return 1;
  const slack = 8;
  return Math.max(1, Math.ceil((naturalHeightPx - slack) / pageHeightPx));
}

/** Printable area — matches @page margins (12mm top/sides, 6mm bottom). */
function printablePageHeightPx(orientation: PrintPageOrientation = 'portrait'): number {
  const { heightPx } = a4PageSizePx(orientation);
  return Math.max(1, heightPx - marginPx(TOP_MARGIN_MM) - marginPx(BOTTOM_MARGIN_MM));
}

/** Content area inside a preview page sheet (below top pad, above footer). */
function previewContentPageHeightPx(orientation: PrintPageOrientation = 'portrait'): number {
  const { heightPx } = a4PageSizePx(orientation);
  return Math.max(
    1,
    heightPx - TOP_PADDING_PX - BOTTOM_PADDING_PX - FOOTER_BAR_PX - CONTENT_FOOTER_GAP_PX
  );
}

const SOURCE_HTML_ATTR = 'data-a4-source-html';

/** In-memory original body HTML — attributes truncate large audit reports. */
const sourceHtmlByBody = new WeakMap<HTMLElement, string>();

type RowUnit = { kind: 'row'; el: HTMLElement; h: number; table: HTMLTableElement };
type BlockUnit = { kind: 'block'; el: HTMLElement; h: number };
type PaginateUnit = RowUnit | BlockUnit;

function readSavedSource(body: HTMLElement): string | null {
  const mem = sourceHtmlByBody.get(body);
  if (mem && mem.includes('rpt-doc')) return mem;
  const attr = body.getAttribute(SOURCE_HTML_ATTR);
  // Legacy full-HTML attribute, or ignore marker-only "1"
  if (attr && attr.includes('rpt-doc')) return attr;
  return null;
}

function ensureOriginalMarkup(doc: Document) {
  const body = doc.body;
  if (!body) return;

  const saved = readSavedSource(body);
  if (saved) {
    body.innerHTML = saved;
    sourceHtmlByBody.set(body, saved);
    return;
  }

  const rpt = body.querySelector('.rpt-doc');
  if (rpt) {
    const html = body.innerHTML;
    sourceHtmlByBody.set(body, html);
    // Marker only — full HTML lives in WeakMap (avoids attribute size limits).
    body.setAttribute(SOURCE_HTML_ATTR, '1');
  }
}

/** Clear saved source when the iframe document is rewritten from React. */
export function clearA4SourceMarkup(doc: Document | null | undefined) {
  const body = doc?.body;
  if (!body) return;
  sourceHtmlByBody.delete(body);
  body.removeAttribute(SOURCE_HTML_ATTR);
}

function preparePreviewLayout(
  doc: Document,
  iframeEl?: HTMLIFrameElement | null,
  orientation: PrintPageOrientation = 'portrait'
) {
  const iframe =
    iframeEl ?? (doc.defaultView?.frameElement as HTMLIFrameElement | null);
  if (iframe) {
    const { widthPx } = a4PageSizePx(orientation);
    iframe.style.width = `${widthPx}px`;
    iframe.style.height = '12000px';
    iframe.style.overflow = 'visible';
  }
  doc.documentElement.style.height = 'auto';
  doc.documentElement.style.overflow = 'visible';
  if (doc.body) {
    doc.body.style.height = 'auto';
    doc.body.style.overflow = 'visible';
    doc.body.style.minHeight = '0';
    // Match sheet content inset so row heights match clipped pages.
    doc.body.style.padding = `${TOP_MARGIN_MM}mm ${TOP_MARGIN_MM}mm ${BOTTOM_MARGIN_MM}mm ${TOP_MARGIN_MM}mm`;
  }
  void doc.body?.offsetHeight;
}

function measureBlockHeight(el: HTMLElement): number {
  const h = Math.max(el.offsetHeight, el.getBoundingClientRect().height);
  if (h > 0) return h;
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  if (!style) return DEFAULT_ROW_PX;
  const line = parseFloat(style.lineHeight) || 16;
  const pad =
    (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
  const margin =
    (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
  return Math.max(line + pad + margin, DEFAULT_ROW_PX);
}

function measureRowHeight(row: HTMLElement): number {
  const h = Math.max(row.offsetHeight, row.getBoundingClientRect().height);
  if (h > 0) return h;
  const first = row.querySelector('td, th') as HTMLElement | null;
  if (first) {
    const cellH = Math.max(first.offsetHeight, first.getBoundingClientRect().height);
    if (cellH > 0) return cellH;
  }
  return DEFAULT_ROW_PX;
}

function pushPaginateEl(el: HTMLElement, units: PaginateUnit[]) {
  if (el.classList.contains('rpt-section')) {
    for (const inner of Array.from(el.children)) {
      if (inner.nodeType === 1) pushPaginateEl(inner as HTMLElement, units);
    }
    return;
  }
  if (el.tagName === 'TABLE' && el.classList.contains('rpt')) {
    const table = el as HTMLTableElement;
    table.querySelectorAll('tbody tr').forEach((tr) => {
      units.push({
        kind: 'row',
        el: tr as HTMLElement,
        h: measureRowHeight(tr as HTMLElement),
        table,
      });
    });
    return;
  }
  units.push({
    kind: 'block',
    el,
    h: measureBlockHeight(el),
  });
}

function collectUnits(doc: Document, rptDoc: HTMLElement): PaginateUnit[] {
  void doc.body?.offsetHeight;
  void rptDoc.offsetHeight;

  const units: PaginateUnit[] = [];
  for (const child of Array.from(rptDoc.children)) {
    if (child.nodeType !== 1) continue;
    pushPaginateEl(child as HTMLElement, units);
  }
  return units;
}

function theadHeight(table: HTMLTableElement): number {
  const head = table.querySelector('thead') as HTMLElement | null;
  if (!head) return 0;
  return Math.max(measureBlockHeight(head), head.getBoundingClientRect().height, 0);
}

function docCloneTable(table: HTMLTableElement): HTMLTableElement {
  const next = table.cloneNode(false) as HTMLTableElement;
  if (table.className) next.className = table.className;
  const colgroup = table.querySelector('colgroup');
  if (colgroup) next.appendChild(colgroup.cloneNode(true));
  const thead = table.querySelector('thead');
  if (thead) next.appendChild(thead.cloneNode(true));
  const tbody = table.ownerDocument.createElement('tbody');
  next.appendChild(tbody);
  return next;
}

function isSectionTitleUnit(unit: PaginateUnit): boolean {
  return unit.kind === 'block' && unit.el.classList.contains('rpt-section-title');
}

/** Title + table header + first data row must stay on the same page. */
function sectionStartHeight(units: PaginateUnit[], start: number): number {
  const title = units[start];
  if (!isSectionTitleUnit(title)) return Math.max(title.h, 1);
  let h = Math.max(title.h, 1);
  const next = units[start + 1];
  if (next?.kind === 'row') {
    h += theadHeight(next.table) + Math.max(next.h, 1);
  }
  return h;
}

function tableSectionTitle(table: HTMLTableElement): HTMLElement | null {
  const section = table.closest('.rpt-section');
  if (section) {
    return section.querySelector('.rpt-section-title');
  }
  const prev = table.previousElementSibling as HTMLElement | null;
  return prev?.classList.contains('rpt-section-title') ? prev : null;
}

/** Bucket units into per-page groups using height inside each sheet's content area. */
function buildPageBuckets(
  units: PaginateUnit[],
  orientation: PrintPageOrientation
): PaginateUnit[][] {
  const contentH = previewContentPageHeightPx(orientation);
  const buckets: PaginateUnit[][] = [[]];
  let page = 0;
  let used = 0;
  let currentTable: HTMLTableElement | null = null;
  let headOnPage = false;

  const nextPage = () => {
    page += 1;
    buckets[page] = [];
    used = 0;
    headOnPage = false;
    currentTable = null;
  };

  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    const h = Math.max(unit.h, 1);

    if (unit.kind === 'row') {
      const th = theadHeight(unit.table);
      const newSegment = unit.table !== currentTable || !headOnPage;

      if (newSegment && th > 0) {
        if (used > 0 && used + th + h > contentH) {
          nextPage();
        }
        used += th;
        currentTable = unit.table;
        headOnPage = true;
      }

      if (used + h > contentH && used > 0) {
        nextPage();
        const th2 = theadHeight(unit.table);
        if (th2 > 0) {
          used += th2;
          currentTable = unit.table;
          headOnPage = true;
        }
      }
    } else {
      const keepH = isSectionTitleUnit(unit) ? sectionStartHeight(units, i) : h;
      if (used > 0 && used + keepH > contentH) {
        nextPage();
      }
      currentTable = null;
      headOnPage = false;
    }

    buckets[page].push(unit);
    used += h;
  }

  return buckets.filter((b) => b.length > 0);
}

/**
 * After sheets are built, move overflowing rows to following pages using real
 * layout heights (fixes Electron / dialog cases where pre-measure was too small).
 */
function reflowOverflowingSheets(
  doc: Document,
  orientation: PrintPageOrientation,
  promo: string
) {
  const { heightPx: sheetH } = a4PageSizePx(orientation);
  const gap = A4_PREVIEW_GAP_PX;
  let guard = 0;

  while (guard++ < 50) {
    const sheets = Array.from(
      doc.querySelectorAll(`.${A4_PREVIEW_SHEET_CLASS}`)
    ) as HTMLElement[];
    let moved = false;

    for (let si = 0; si < sheets.length; si++) {
      const sheet = sheets[si];
      const pageDoc = sheet.querySelector('.rpt-doc') as HTMLElement | null;
      if (!pageDoc) continue;

      void sheet.offsetHeight;
      const cut = lastRowPastFooter(pageDoc, sheet);
      if (!cut) continue;
      const sourceTable = cut.closest('table.rpt') as HTMLTableElement | null;
      if (!sourceTable) continue;

      const overflowRows: HTMLElement[] = [];
      while (true) {
        const last = lastRowPastFooter(pageDoc, sheet);
        if (!last) break;
        const tbl = last.closest('table.rpt') as HTMLTableElement | null;
        if (tbl !== sourceTable) break;
        const tbody = last.parentElement;
        if (!tbody) break;
        overflowRows.unshift(last);
        last.remove();
        if (sourceTable.tBodies[0] && sourceTable.tBodies[0].rows.length === 0) break;
      }

      if (!overflowRows.length) continue;
      moved = true;

      // Ensure a next sheet exists.
      let nextSheet = sheets[si + 1];
      if (!nextSheet) {
        const top = (si + 1) * (sheetH + gap);
        const gapEl = doc.createElement('div');
        gapEl.className = A4_PREVIEW_GAP_CLASS;
        gapEl.setAttribute('aria-hidden', 'true');
        gapEl.style.cssText = [
          'position:absolute',
          'left:0',
          'right:0',
          `top:${top - gap}px`,
          `height:${gap}px`,
          'background:#d4d4d8',
          'z-index:0',
          'pointer-events:none',
        ].join(';');
        doc.body.appendChild(gapEl);

        nextSheet = doc.createElement('div');
        nextSheet.className = A4_PREVIEW_SHEET_CLASS;
        nextSheet.style.cssText = sheetChromeCss(top, sheetH);
        const nextDoc = doc.createElement('div');
        nextDoc.className = 'rpt-doc';
        nextDoc.style.cssText = 'position:relative;overflow:hidden;max-width:100%';
        nextSheet.appendChild(nextDoc);
        const foot = makeFoot(doc, promo, 'Page');
        styleSheetFoot(foot);
        nextSheet.appendChild(foot);
        doc.body.appendChild(nextSheet);
      }

      const nextDoc = nextSheet.querySelector('.rpt-doc') as HTMLElement;
      const sourceKey = (sourceTable.getAttribute('data-section') || '').trim();
      const destTables = Array.from(nextDoc.querySelectorAll('table.rpt')) as HTMLTableElement[];
      let destTable =
        (sourceKey
          ? destTables.find((t) => (t.getAttribute('data-section') || '').trim() === sourceKey)
          : null) || null;
      if (!destTable) {
        destTable = docCloneTable(sourceTable);
        nextDoc.insertBefore(destTable, nextDoc.firstChild);
      }
      const destBody = destTable.tBodies[0] || destTable.createTBody();
      const frag = doc.createDocumentFragment();
      overflowRows.forEach((row) => frag.appendChild(row));
      destBody.insertBefore(frag, destBody.firstChild);

      const leftoverBody = sourceTable.tBodies[0];
      if (leftoverBody && leftoverBody.rows.length === 0) {
        const title = tableSectionTitle(sourceTable);
        const section = sourceTable.closest('.rpt-section');
        sourceTable.remove();
        if (title) nextDoc.insertBefore(title, destTable);
        if (section && !section.querySelector('table.rpt')) section.remove();
      }
    }

    // Pull rows back from the next page while they still fit above the footer.
    const afterPush = Array.from(
      doc.querySelectorAll(`.${A4_PREVIEW_SHEET_CLASS}`)
    ) as HTMLElement[];
    for (let si = 0; si < afterPush.length - 1; si++) {
      const sheet = afterPush[si];
      const pageDoc = sheet.querySelector('.rpt-doc') as HTMLElement | null;
      const nextSheet = afterPush[si + 1];
      const nextDoc = nextSheet?.querySelector('.rpt-doc') as HTMLElement | null;
      if (!pageDoc || !nextDoc) continue;

      while (true) {
        const nextRow = nextDoc.querySelector('table.rpt tbody tr') as HTMLElement | null;
        if (!nextRow) break;
        const nextTable = nextRow.closest('table.rpt') as HTMLTableElement | null;
        if (!nextTable) break;

        const destTables = pageDoc.querySelectorAll('table.rpt');
        const destTable = destTables[destTables.length - 1] as HTMLTableElement | null;
        const destKey = (destTable?.getAttribute('data-section') || '').trim();
        const nextKey = (nextTable.getAttribute('data-section') || '').trim();
        const destClosed = Boolean(destTable?.querySelector('tr.totals'));

        // Next invoice/section — never glue its lines under the previous Total.
        if (destClosed && destKey !== nextKey) {
          const chunk =
            (nextTable.closest('.rpt-section') as HTMLElement | null) || nextTable;
          const title = nextTable.previousElementSibling as HTMLElement | null;
          const moveTitle =
            title?.classList.contains('rpt-section-title') &&
            !chunk.classList.contains('rpt-section')
              ? title
              : null;
          if (chunk.classList.contains('rpt-section')) {
            pageDoc.appendChild(chunk);
          } else {
            if (moveTitle) pageDoc.appendChild(moveTitle);
            pageDoc.appendChild(nextTable);
          }
          void sheet.offsetHeight;
          if (lastRowPastFooter(pageDoc, sheet)) {
            if (chunk.classList.contains('rpt-section')) {
              nextDoc.insertBefore(chunk, nextDoc.firstChild);
            } else {
              nextDoc.insertBefore(nextTable, nextDoc.firstChild);
              if (moveTitle) nextDoc.insertBefore(moveTitle, nextTable);
            }
            break;
          }
          moved = true;
          continue;
        }

        if (!destTable) {
          const cloned = docCloneTable(nextTable);
          pageDoc.appendChild(cloned);
        }
        const target = (pageDoc.querySelectorAll('table.rpt')[
          pageDoc.querySelectorAll('table.rpt').length - 1
        ] || destTable) as HTMLTableElement;
        const destBody = target.tBodies[0] || target.createTBody();
        destBody.appendChild(nextRow);
        void sheet.offsetHeight;

        if (lastRowPastFooter(pageDoc, sheet)) {
          const backBody = nextTable.tBodies[0] || nextTable.createTBody();
          backBody.insertBefore(nextRow, backBody.firstChild);
          break;
        }

        moved = true;
        if (nextTable.tBodies[0] && nextTable.tBodies[0].rows.length === 0) {
          const orphanTitle = nextTable.previousElementSibling as HTMLElement | null;
          nextTable.remove();
          if (orphanTitle?.classList.contains('rpt-section-title')) orphanTitle.remove();
        }
      }
    }

    if (!moved) break;
  }

  // Re-number pages / layout tops / body minHeight / footers.
  Array.from(doc.querySelectorAll(`.${A4_PREVIEW_SHEET_CLASS}`)).forEach((sheet) => {
    const rows = sheet.querySelectorAll('table.rpt tbody tr').length;
    const blocks = sheet.querySelectorAll('.rpt-doc > :not(table)').length;
    if (rows === 0 && blocks === 0) sheet.remove();
  });
  const sheets = Array.from(
    doc.querySelectorAll(`.${A4_PREVIEW_SHEET_CLASS}`)
  ) as HTMLElement[];
  const gaps = Array.from(doc.querySelectorAll(`.${A4_PREVIEW_GAP_CLASS}`));
  gaps.forEach((g) => g.remove());

  const totalPages = Math.max(1, sheets.length);
  sheets.forEach((sheet, i) => {
    const top = i * (sheetH + gap);
    sheet.setAttribute('data-page', String(i + 1));
    sheet.style.top = `${top}px`;
    if (i > 0) {
      const gapEl = doc.createElement('div');
      gapEl.className = A4_PREVIEW_GAP_CLASS;
      gapEl.setAttribute('aria-hidden', 'true');
      gapEl.style.cssText = [
        'position:absolute',
        'left:0',
        'right:0',
        `top:${top - gap}px`,
        `height:${gap}px`,
        'background:#d4d4d8',
        'z-index:0',
        'pointer-events:none',
      ].join(';');
      doc.body.insertBefore(gapEl, sheet);
    }
    const foot = sheet.querySelector(`.${A4_PAGE_FOOT_CLASS}`) as HTMLDivElement | null;
    if (foot) {
      const pageEl = foot.querySelector('.a4-page-foot-page');
      if (pageEl) pageEl.textContent = `Page ${i + 1} of ${totalPages}`;
    }
  });

  const layoutHeight = totalPages * sheetH + Math.max(0, totalPages - 1) * gap;
  doc.body.style.minHeight = `${layoutHeight}px`;
  return totalPages;
}

function sheetPaddingCss(): string {
  return `padding:${TOP_MARGIN_MM}mm ${TOP_MARGIN_MM}mm calc(${BOTTOM_MARGIN_MM}mm + ${FOOTER_BAR_PX}px + ${CONTENT_FOOTER_GAP_PX}px) ${TOP_MARGIN_MM}mm`;
}

function sheetChromeCss(topPx: number, sheetH: number): string {
  return [
    'position:absolute',
    'left:0',
    'right:0',
    `top:${topPx}px`,
    `height:${sheetH}px`,
    'overflow:hidden',
    sheetPaddingCss(),
    'box-sizing:border-box',
    'background:#fff',
    'box-shadow:0 1px 4px rgba(0,0,0,.12)',
    'z-index:1',
  ].join(';');
}

/** Y inside the sheet where the footer rule starts, minus a small gap. */
function contentStopY(sheet: HTMLElement): number {
  const foot = sheet.querySelector(`.${A4_PAGE_FOOT_CLASS}`) as HTMLElement | null;
  const sheetRect = sheet.getBoundingClientRect();
  if (foot) {
    return foot.getBoundingClientRect().top - sheetRect.top - CONTENT_FOOTER_GAP_PX;
  }
  return sheetRect.height - BOTTOM_PADDING_PX - FOOTER_BAR_PX - CONTENT_FOOTER_GAP_PX;
}

function rowBottomInSheet(row: HTMLElement, sheet: HTMLElement): number {
  return row.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top;
}

function lastRowPastFooter(pageDoc: HTMLElement, sheet: HTMLElement): HTMLElement | null {
  const stopY = contentStopY(sheet);
  const rows = Array.from(pageDoc.querySelectorAll('table.rpt tbody tr')) as HTMLElement[];
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rowBottomInSheet(rows[i], sheet) > stopY + 0.5) return rows[i];
  }
  return null;
}

function populatePageDoc(pageDoc: HTMLElement, pageUnits: PaginateUnit[]) {
  let i = 0;
  while (i < pageUnits.length) {
    const unit = pageUnits[i];
    if (unit.kind === 'block') {
      pageDoc.appendChild(unit.el.cloneNode(true));
      i += 1;
      continue;
    }

    const table = unit.table;
    const rowNodes: HTMLElement[] = [];
    while (i < pageUnits.length && pageUnits[i].kind === 'row' && pageUnits[i].table === table) {
      rowNodes.push(pageUnits[i].el.cloneNode(true) as HTMLElement);
      i += 1;
    }

    const newTable = docCloneTable(table);
    const tbody = newTable.querySelector('tbody');
    rowNodes.forEach((row) => tbody?.appendChild(row));
    pageDoc.appendChild(newTable);
  }
}

function clearPageFeet(doc: Document) {
  doc.querySelectorAll(`.${A4_PAGE_FOOT_CLASS}`).forEach((el) => el.remove());
}

function clearPreviewLayout(doc: Document) {
  doc.querySelectorAll(`.${A4_PREVIEW_SHEET_CLASS}, .${A4_PREVIEW_GAP_CLASS}`).forEach((el) =>
    el.remove()
  );
  doc.documentElement.classList.remove('a4-preview-layout');
  doc.documentElement.style.background = '';
  if (doc.body) {
    doc.body.style.background = '';
    doc.body.style.minHeight = '';
    doc.body.style.padding = '';
    doc.body.style.position = '';
  }
}

function makeFoot(doc: Document, promo: string, pageLabel: string): HTMLDivElement {
  const foot = doc.createElement('div');
  foot.className = A4_PAGE_FOOT_CLASS;
  foot.setAttribute('aria-hidden', 'true');

  const left = doc.createElement('span');
  left.className = 'a4-page-foot-promo';
  left.textContent = promo;

  const right = doc.createElement('span');
  right.className = 'a4-page-foot-page';
  right.textContent = pageLabel;

  foot.appendChild(left);
  foot.appendChild(right);
  return foot;
}

function styleSheetFoot(foot: HTMLDivElement) {
  // Inset to the same 12mm content box as .rpt-head so the rule matches header width.
  foot.style.position = 'absolute';
  foot.style.left = `${TOP_MARGIN_MM}mm`;
  foot.style.right = `${TOP_MARGIN_MM}mm`;
  foot.style.bottom = `${BOTTOM_MARGIN_MM}mm`;
  foot.style.top = 'auto';
  foot.style.zIndex = '2';
  foot.style.background = '#fff';
  foot.style.paddingLeft = '0';
  foot.style.paddingRight = '0';
  foot.style.paddingTop = '6px';
  foot.style.boxSizing = 'border-box';
}

/** Full A4 sheet + gap — used for preview scroll / page nav. */
export function previewPageStepPx(orientation: PrintPageOrientation = 'portrait'): number {
  return a4PageSizePx(orientation).heightPx + A4_PREVIEW_GAP_PX;
}

export function detectPrintOrientation(html: string): PrintPageOrientation {
  return /size:\s*A4\s+landscape/i.test(html) ? 'landscape' : 'portrait';
}

function readFooterPromo(doc: Document): string {
  return (
    doc.body?.getAttribute('data-promo')?.trim() ||
    doc.querySelector('.a4-footer-meta')?.getAttribute('data-promo')?.trim() ||
    ''
  );
}

function measureContentHeight(doc: Document): number {
  const body = doc.body;
  if (!body) return 0;

  const prevMin = body.style.minHeight;
  body.style.minHeight = '0px';

  const rpt = doc.querySelector('.rpt-doc') as HTMLElement | null;
  let h = 0;
  if (rpt) {
    const style = doc.defaultView?.getComputedStyle(body);
    const padTop = style ? parseFloat(style.paddingTop) || 0 : TOP_PADDING_PX;
    const padBottom = style ? parseFloat(style.paddingBottom) || 0 : BOTTOM_PADDING_PX;
    h = Math.ceil(rpt.offsetHeight + padTop + padBottom);
  } else {
    h = Math.ceil(Math.max(body.scrollHeight, body.offsetHeight));
  }

  body.style.minHeight = prevMin;
  return h;
}

function injectPageFeet(
  doc: Document,
  orientation: PrintPageOrientation,
  mode: 'preview' | 'print'
): number {
  const printableStep =
    mode === 'print'
      ? printablePageHeightPx(orientation)
      : previewContentPageHeightPx(orientation);
  doc.body.style.position = 'relative';
  clearPageFeet(doc);

  const natural = measureContentHeight(doc);
  if (printableStep <= 0) return 1;

  const totalPages = estimatePagesFromNaturalHeight(natural, printableStep);
  const promo = readFooterPromo(doc);

  for (let i = 0; i < totalPages; i++) {
    const foot = makeFoot(doc, promo, `Page ${i + 1} of ${totalPages}`);

    if (totalPages === 1) {
      foot.style.position = 'absolute';
      foot.style.left = '12mm';
      foot.style.right = '12mm';
      foot.style.bottom = mode === 'print' ? '0' : `${BOTTOM_PADDING_PX}px`;
      foot.style.top = 'auto';
    } else {
      foot.style.position = 'absolute';
      foot.style.left = '12mm';
      foot.style.right = '12mm';
      foot.style.bottom = 'auto';
      foot.style.top = `${(i + 1) * printableStep - FOOTER_BAR_PX}px`;
    }

    doc.body.appendChild(foot);
  }

  return totalPages;
}

function applyPrintSheetStyle(doc: Document, orientation: PrintPageOrientation) {
  const id = 'a4-print-sheet-style';
  let style = doc.getElementById(id) as HTMLStyleElement | null;
  if (!style) {
    style = doc.createElement('style');
    style.id = id;
    doc.head.appendChild(style);
  }
  const landscape = orientation === 'landscape';
  const pageSize = landscape ? 'A4 landscape' : 'A4';
  const widthMm = landscape ? '297mm' : '210mm';
  const heightMm = landscape ? '210mm' : '297mm';
  // Sheets already include 12mm padding — extra @page margin shoves the footer off the paper.
  for (const el of Array.from(doc.querySelectorAll('style'))) {
    if (el === style) continue;
    const text = el.textContent || '';
    if (!/@page/.test(text)) continue;
    el.textContent = text.replace(
      /(@page\s*\{[^}]*?)\bmargin\s*:[^;]+;/g,
      '$1margin: 0;'
    );
  }
  style.textContent = `
    @media print {
      @page { size: ${pageSize}; margin: 0 !important; }
      html, body {
        width: auto !important;
        max-width: none !important;
        min-height: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #fff !important;
        position: static !important;
      }
      .a4-preview-gap { display: none !important; }
      .a4-preview-sheet {
        position: relative !important;
        left: auto !important;
        right: auto !important;
        top: auto !important;
        width: ${widthMm} !important;
        height: ${heightMm} !important;
        max-height: ${heightMm} !important;
        overflow: hidden !important;
        box-shadow: none !important;
        page-break-after: always;
        break-after: page;
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .a4-preview-sheet:last-of-type {
        page-break-after: auto;
        break-after: auto;
      }
      .a4-preview-sheet .a4-page-foot {
        position: absolute !important;
        left: 12mm !important;
        right: 12mm !important;
        bottom: 6mm !important;
        top: auto !important;
      }
    }
  `;
}

/**
 * Screen preview — each page is a clipped sheet with its own content + footer.
 * Returns total page count.
 */
export function injectA4PreviewFeet(
  doc: Document | null | undefined,
  orientation: PrintPageOrientation = 'portrait',
  opts?: { iframe?: HTMLIFrameElement | null }
): number {
  if (!doc?.body) return 1;

  clearPreviewLayout(doc);
  clearPageFeet(doc);
  ensureOriginalMarkup(doc);
  if (!doc.querySelector('.rpt-doc')) return 1;

  preparePreviewLayout(doc, opts?.iframe, orientation);

  const rptDoc = doc.querySelector('.rpt-doc') as HTMLElement | null;
  if (!rptDoc) return 1;

  const units = collectUnits(doc, rptDoc);
  if (!units.length) return 1;

  const buckets = buildPageBuckets(units, orientation);
  let totalPages = Math.max(1, buckets.length);
  const promo = readFooterPromo(doc);
  const { heightPx: sheetH } = a4PageSizePx(orientation);
  const gap = A4_PREVIEW_GAP_PX;
  let layoutHeight = totalPages * sheetH + Math.max(0, totalPages - 1) * gap;

  rptDoc.remove();

  doc.documentElement.classList.add('a4-preview-layout');
  doc.documentElement.style.background = '#d4d4d8';
  doc.body.style.position = 'relative';
  doc.body.style.background = 'transparent';
  doc.body.style.padding = '0';
  doc.body.style.margin = '0';
  doc.body.style.minHeight = `${layoutHeight}px`;

  for (let i = 0; i < totalPages; i++) {
    const top = i * (sheetH + gap);

    if (i > 0) {
      const gapEl = doc.createElement('div');
      gapEl.className = A4_PREVIEW_GAP_CLASS;
      gapEl.setAttribute('aria-hidden', 'true');
      gapEl.style.cssText = [
        'position:absolute',
        'left:0',
        'right:0',
        `top:${top - gap}px`,
        `height:${gap}px`,
        'background:#d4d4d8',
        'z-index:0',
        'pointer-events:none',
      ].join(';');
      doc.body.appendChild(gapEl);
    }

    const sheet = doc.createElement('div');
    sheet.className = A4_PREVIEW_SHEET_CLASS;
    sheet.setAttribute('data-page', String(i + 1));
    sheet.style.cssText = sheetChromeCss(top, sheetH);

    const pageDoc = doc.createElement('div');
    pageDoc.className = 'rpt-doc';
    pageDoc.style.cssText = 'position:relative;overflow:hidden;max-width:100%';
    populatePageDoc(pageDoc, buckets[i] || []);
    sheet.appendChild(pageDoc);

    const foot = makeFoot(doc, promo, `Page ${i + 1} of ${totalPages}`);
    styleSheetFoot(foot);
    sheet.appendChild(foot);

    doc.body.appendChild(sheet);
  }

  // Real layout pass — move any clipped rows onto following pages.
  void doc.body.offsetHeight;
  totalPages = reflowOverflowingSheets(doc, orientation, promo);
  layoutHeight = totalPages * sheetH + Math.max(0, totalPages - 1) * gap;
  doc.body.style.minHeight = `${layoutHeight}px`;
  applyPrintSheetStyle(doc, orientation);

  return totalPages;
}

/** Total preview layout height (all sheets + gaps). */
export function measureA4PreviewLayoutHeight(
  doc: Document | null | undefined,
  orientation: PrintPageOrientation = 'portrait',
  totalPages = 1
): number {
  const { heightPx: sheetH } = a4PageSizePx(orientation);
  const pages = Math.max(1, totalPages);
  return pages * sheetH + Math.max(0, pages - 1) * A4_PREVIEW_GAP_PX;
}

/**
 * Print/PDF — same A4 sheets as preview so footer stays on the page.
 */
export function injectA4PrintFoot(
  doc: Document | null | undefined,
  orientation: PrintPageOrientation = 'portrait',
  opts?: { iframe?: HTMLIFrameElement | null }
): void {
  if (!doc?.body) return;
  if (doc.querySelector(`.${A4_PREVIEW_SHEET_CLASS}`)) {
    applyPrintSheetStyle(doc, orientation);
    return;
  }
  if (doc.querySelector('.rpt-doc')) {
    injectA4PreviewFeet(doc, orientation, opts);
    return;
  }
  clearPreviewLayout(doc);
  injectPageFeet(doc, orientation, 'print');
}
