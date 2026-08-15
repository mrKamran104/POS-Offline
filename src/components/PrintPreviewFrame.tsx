import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { cn } from '@/lib/utils';
import {
  a4PageSizePx,
  type PrintPageOrientation,
} from '@/lib/print/styles';
import {
  injectA4PreviewFeet,
  measureA4PreviewLayoutHeight,
  previewPageStepPx,
  clearA4SourceMarkup,
} from '@/lib/print/pageFeet';

function thermalPaperWidthPx(paper: '58mm' | '80mm') {
  return Math.round(((paper === '58mm' ? 58 : 80) / 25.4) * 96);
}

type PrintPreviewVariant = 'thermal' | 'a4';

export type PrintPreviewPageInfo = {
  currentPage: number;
  totalPages: number;
};

export type PrintPreviewFindResult = {
  matchCount: number;
  /** 1-based active match; 0 when no matches */
  activeIndex: number;
};

export type PrintPreviewHandle = {
  scrollToPage: (page: number) => void;
  getPageInfo: () => PrintPreviewPageInfo;
  /** Highlight matches in preview (like Find). Empty query clears. */
  find: (query: string) => PrintPreviewFindResult;
  findNext: () => PrintPreviewFindResult;
  findPrev: () => PrintPreviewFindResult;
  clearFind: () => void;
  /** Paginated preview HTML — print this so paper matches the on-screen sheets. */
  getPrintHtml: () => string | null;
};

const FIND_MARK_ATTR = 'data-print-find';
const FIND_STYLE_ID = 'print-preview-find-style';
const FIND_STYLE_CSS = `
mark[${FIND_MARK_ATTR}] {
  background: #ffe566;
  color: inherit;
  padding: 0 0.05em;
  border-radius: 1px;
}
mark[${FIND_MARK_ATTR}][data-active="1"] {
  background: #ff9f1a;
  outline: 1px solid #d97706;
}
`;

function ensureFindStyle(doc: Document) {
  if (doc.getElementById(FIND_STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = FIND_STYLE_ID;
  style.textContent = FIND_STYLE_CSS;
  doc.head.appendChild(style);
}

function clearFindHighlights(doc: Document) {
  const marks = Array.from(doc.querySelectorAll(`mark[${FIND_MARK_ATTR}]`));
  for (const mark of marks) {
    const parent = mark.parentNode;
    if (!parent) continue;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    parent.normalize();
  }
}

function collectFindableTextNodes(doc: Document): Text[] {
  const out: Text[] = [];
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const parent = node.parentElement;
    if (!parent) continue;
    if (parent.closest(`script, style, mark[${FIND_MARK_ATTR}]`)) continue;
    if (!node.nodeValue?.trim()) continue;
    out.push(node);
  }
  return out;
}

function applyFindHighlights(doc: Document, query: string): HTMLElement[] {
  clearFindHighlights(doc);
  const q = query.trim();
  if (!q) return [];
  ensureFindStyle(doc);
  const lower = q.toLowerCase();
  const marks: HTMLElement[] = [];
  // Snapshot first — wrapping mutates the tree
  for (const node of collectFindableTextNodes(doc)) {
    const text = node.nodeValue || '';
    const lowerText = text.toLowerCase();
    if (!lowerText.includes(lower)) continue;

    const frag = doc.createDocumentFragment();
    let i = 0;
    while (i < text.length) {
      const idx = lowerText.indexOf(lower, i);
      if (idx === -1) {
        frag.appendChild(doc.createTextNode(text.slice(i)));
        break;
      }
      if (idx > i) frag.appendChild(doc.createTextNode(text.slice(i, idx)));
      const mark = doc.createElement('mark');
      mark.setAttribute(FIND_MARK_ATTR, '1');
      mark.textContent = text.slice(idx, idx + q.length);
      marks.push(mark);
      frag.appendChild(mark);
      i = idx + q.length;
    }
    node.parentNode?.replaceChild(frag, node);
  }
  return marks;
}

function offsetTopInDocument(el: HTMLElement): number {
  let y = 0;
  let n: HTMLElement | null = el;
  while (n) {
    y += n.offsetTop;
    n = n.offsetParent as HTMLElement | null;
  }
  return y;
}

interface PrintPreviewFrameProps {
  html: string;
  variant: PrintPreviewVariant;
  paperWidth?: '58mm' | '80mm';
  className?: string;
  /**
   * Manual zoom for A4 (e.g. 0.75 / 1 / 1.25).
   * When set, skips auto-fit-to-width. Thermal ignores this.
   */
  scale?: number;
  /** A4 only — fires when page estimate / scroll page changes. */
  onPageInfo?: (info: PrintPreviewPageInfo) => void;
  /** A4 page orientation (default portrait). */
  orientation?: PrintPageOrientation;
  /** When false, skip layout work (e.g. dialog closed). Default true. */
  active?: boolean;
  /**
   * Preview-only: click a body row (not totals) in `.rpt` tables.
   * Receives trimmed cell texts left→right. Does not affect print HTML.
   */
  onTableRowClick?: (cells: string[]) => void;
}

function extractBodyHtml(fullHtml: string): string {
  const open = fullHtml.match(/<body\b[^>]*>/i);
  if (!open || open.index == null) return fullHtml;
  const start = open.index + open[0].length;
  const close = fullHtml.toLowerCase().lastIndexOf('</body>');
  if (close < start) return fullHtml.slice(start);
  return fullHtml.slice(start, close);
}

function extractBodyAttrs(fullHtml: string): Record<string, string> {
  const match = fullHtml.match(/<body([^>]*)>/i);
  if (!match?.[1]) return {};
  const attrs: Record<string, string> = {};
  const attrRe = /([\w:-]+)(?:=(?:"([^"]*)"|'([^']*)'|(\S+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(match[1]))) {
    attrs[m[1]] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return attrs;
}

function applyBodyAttrs(body: HTMLBodyElement, attrs: Record<string, string>) {
  if ('data-promo' in attrs) {
    const promo = attrs['data-promo'];
    if (promo) body.setAttribute('data-promo', promo);
    else body.removeAttribute('data-promo');
  }
}

function extractStyleCss(fullHtml: string): string | null {
  const match = fullHtml.match(/<style[^>]*>([\s\S]*?)<\/style>/i);
  return match ? match[1] : null;
}

/**
 * Live HTML preview.
 * Updates an existing iframe document in place so typing in Invoice Setup
 * does not lose focus to the preview pane.
 */
export const PrintPreviewFrame = forwardRef<PrintPreviewHandle, PrintPreviewFrameProps>(
  function PrintPreviewFrame(
    {
      html,
      variant,
      paperWidth = '80mm',
      className,
      scale,
      onPageInfo,
      orientation = 'portrait',
      active = true,
      onTableRowClick,
    },
    ref
  ) {
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const a4ContainerRef = useRef<HTMLDivElement>(null);
    const thermalContainerRef = useRef<HTMLDivElement>(null);
    const [contentHeight, setContentHeight] = useState(() =>
      variant === 'a4' ? a4PageSizePx(orientation).heightPx : 320
    );
    const [totalPages, setTotalPages] = useState(1);
    const [a4Scale, setA4Scale] = useState(scale ?? 0.85);
    const [thermalScale, setThermalScale] = useState(1.75);
    const readyRef = useRef(false);
    const styleElRef = useRef<HTMLStyleElement | null>(null);
    const lastMeasuredRef = useRef(0);
    const lastPagesRef = useRef(1);
    const onPageInfoRef = useRef(onPageInfo);
    onPageInfoRef.current = onPageInfo;
    const onTableRowClickRef = useRef(onTableRowClick);
    onTableRowClickRef.current = onTableRowClick;
    const findMarksRef = useRef<HTMLElement[]>([]);
    const findActiveRef = useRef(-1);
    const findQueryRef = useRef('');
    const effectiveScaleRef = useRef(0.85);

    const { widthPx: pageWidthPx, heightPx: pageHeightPx } = a4PageSizePx(orientation);

    const effectiveScale = scale != null && scale > 0 ? scale : a4Scale;
    effectiveScaleRef.current = effectiveScale;
    const isPaginatedReport = variant === 'a4' && html.includes('rpt-doc');
    const previewStepPx = previewPageStepPx(orientation);
    const pageStepPx = previewStepPx * effectiveScale;

    const emitPageInfo = useCallback((page: number, pages: number) => {
      const info = {
        currentPage: Math.min(pages, Math.max(1, page)),
        totalPages: pages,
      };
      onPageInfoRef.current?.(info);
      return info;
    }, []);

    const readCurrentPageFromScroll = useCallback(() => {
      const el = a4ContainerRef.current;
      if (!el || variant !== 'a4') return 1;
      if (pageStepPx <= 0) return 1;
      const page = Math.min(totalPages, Math.floor(el.scrollTop / pageStepPx + 0.001) + 1);
      return Math.max(1, page);
    }, [variant, pageStepPx, totalPages]);

    const syncScrollPage = useCallback(() => {
      if (variant !== 'a4') return;
      emitPageInfo(readCurrentPageFromScroll(), totalPages);
    }, [variant, readCurrentPageFromScroll, emitPageInfo, totalPages]);

    const findResult = useCallback((): PrintPreviewFindResult => {
      const count = findMarksRef.current.length;
      if (count === 0) return { matchCount: 0, activeIndex: 0 };
      return { matchCount: count, activeIndex: findActiveRef.current + 1 };
    }, []);

    const scrollToFindMark = useCallback((index: number) => {
      const marks = findMarksRef.current;
      if (!marks.length) return;
      const i = ((index % marks.length) + marks.length) % marks.length;
      findActiveRef.current = i;
      marks.forEach((m, idx) => {
        if (idx === i) m.setAttribute('data-active', '1');
        else m.removeAttribute('data-active');
      });
      const mark = marks[i];
      const container = a4ContainerRef.current;
      const iframe = iframeRef.current;
      if (!mark || !container || !iframe || variant !== 'a4') return;

      // Iframe content coords are unscaled; iframe element is CSS-scaled in the parent.
      const markTopInIframe = offsetTopInDocument(mark);
      const scale = effectiveScaleRef.current;
      const pad = 12; // matches container p-3
      container.scrollTo({
        top: Math.max(0, pad + markTopInIframe * scale - 56),
        behavior: 'smooth',
      });
      window.setTimeout(() => {
        emitPageInfo(readCurrentPageFromScroll(), lastPagesRef.current);
      }, 280);
    }, [variant, emitPageInfo, readCurrentPageFromScroll]);

    const runFind = useCallback(
      (query: string): PrintPreviewFindResult => {
        const doc = iframeRef.current?.contentDocument;
        findQueryRef.current = query;
        if (!doc?.body) {
          findMarksRef.current = [];
          findActiveRef.current = -1;
          return { matchCount: 0, activeIndex: 0 };
        }
        const marks = applyFindHighlights(doc, query);
        findMarksRef.current = marks;
        if (!marks.length) {
          findActiveRef.current = -1;
          return { matchCount: 0, activeIndex: 0 };
        }
        scrollToFindMark(0);
        return findResult();
      },
      [scrollToFindMark, findResult]
    );

    const clearFind = useCallback(() => {
      findQueryRef.current = '';
      findMarksRef.current = [];
      findActiveRef.current = -1;
      const doc = iframeRef.current?.contentDocument;
      if (doc) clearFindHighlights(doc);
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        scrollToPage: (page: number) => {
          const el = a4ContainerRef.current;
          if (!el || variant !== 'a4') return;
          const target = Math.min(totalPages, Math.max(1, Math.floor(page)));
          el.scrollTo({ top: (target - 1) * pageStepPx, behavior: 'smooth' });
          emitPageInfo(target, totalPages);
        },
        getPageInfo: () => ({
          currentPage: readCurrentPageFromScroll(),
          totalPages,
        }),
        find: (query: string) => runFind(query),
        findNext: () => {
          if (!findMarksRef.current.length) return findResult();
          scrollToFindMark(findActiveRef.current + 1);
          return findResult();
        },
        findPrev: () => {
          if (!findMarksRef.current.length) return findResult();
          scrollToFindMark(findActiveRef.current - 1);
          return findResult();
        },
        clearFind,
        getPrintHtml: () => {
          const doc = iframeRef.current?.contentDocument;
          if (!doc?.documentElement) return null;
          if (!doc.querySelector('.a4-preview-sheet')) return null;
          const clone = doc.documentElement.cloneNode(true) as HTMLElement;
          for (const mark of Array.from(clone.querySelectorAll(`mark[${FIND_MARK_ATTR}]`))) {
            const parent = mark.parentNode;
            if (!parent) continue;
            while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
            parent.removeChild(mark);
          }
          clone.querySelector(`#${FIND_STYLE_ID}`)?.remove();
          clone.normalize();
          return `<!DOCTYPE html>${clone.outerHTML}`;
        },
      }),
      [
        variant,
        totalPages,
        pageStepPx,
        emitPageInfo,
        readCurrentPageFromScroll,
        runFind,
        scrollToFindMark,
        findResult,
        clearFind,
      ]
    );

    /** Display height (+ natural height for page count). */
    const measureHeights = useCallback(() => {
      const iframe = iframeRef.current;
      const doc = iframe?.contentDocument;
      if (!iframe || !doc?.body) return { display: 0, natural: 0 };

      const htmlEl = doc.documentElement;
      const body = doc.body;
      const prev = {
        iframe: iframe.style.height,
        html: htmlEl.style.height,
        body: body.style.height,
        bodyMin: body.style.minHeight,
        htmlOverflow: htmlEl.style.overflow,
        bodyOverflow: body.style.overflow,
      };

      // Tall probe — never 0 (reloads about:blank) and never `auto` (height ratchets).
      iframe.style.height = `${Math.max(pageHeightPx * 4, 4000)}px`;
      htmlEl.style.height = 'auto';
      htmlEl.style.overflow = 'visible';
      body.style.height = 'auto';
      body.style.minHeight = '0px';
      body.style.overflow = 'visible';
      void body.offsetHeight;

      const rpt = doc.querySelector('.rpt-doc') as HTMLElement | null;
      let natural = 0;
      if (rpt) {
        const style = doc.defaultView?.getComputedStyle(body);
        const padTop = style ? parseFloat(style.paddingTop) || 0 : 0;
        const padBottom = style ? parseFloat(style.paddingBottom) || 0 : 0;
        natural = Math.ceil(rpt.offsetHeight + padTop + padBottom);
      } else {
        natural = Math.ceil(Math.max(body.scrollHeight, body.offsetHeight));
      }

      const floor = variant === 'thermal' ? 0 : pageHeightPx;
      const display = Math.max(natural, floor);

      iframe.style.height = prev.iframe;
      htmlEl.style.height = prev.html;
      htmlEl.style.overflow = prev.htmlOverflow;
      body.style.height = prev.body;
      body.style.minHeight = prev.bodyMin;
      body.style.overflow = prev.bodyOverflow;

      return {
        display: display > 0 ? display : 0,
        natural: natural > 0 ? natural : 0,
      };
    }, [pageHeightPx, variant]);

    const paginateA4 = useCallback(() => {
      const iframe = iframeRef.current;
      const doc = iframe?.contentDocument;
      if (!iframe || !doc?.body) return false;
      if (!doc.querySelector('.rpt-doc') && !doc.querySelector('.a4-preview-sheet')) return false;

      try {
        iframe.style.height = `${Math.max(pageHeightPx * 8, 12000)}px`;
        void doc.body.offsetHeight;

        const pages = injectA4PreviewFeet(doc, orientation, { iframe });
        const nextHeight = measureA4PreviewLayoutHeight(doc, orientation, pages);
        iframe.style.height = `${nextHeight}px`;

        lastMeasuredRef.current = nextHeight;
        lastPagesRef.current = pages;
        setContentHeight(nextHeight);
        setTotalPages(pages);
        return doc.querySelectorAll('.a4-preview-sheet').length > 0;
      } catch (err) {
        console.error('[print-preview] paginate failed', err);
        const fallback = Math.max(
          doc.body.scrollHeight,
          doc.documentElement.scrollHeight,
          pageHeightPx
        );
        iframe.style.height = `${fallback}px`;
        setContentHeight(fallback);
        return false;
      }
    }, [orientation, pageHeightPx]);

    const syncHeight = useCallback(() => {
      const iframe = iframeRef.current;
      const doc = iframe?.contentDocument;
      if (!iframe || !doc?.body) return;

      if (variant !== 'a4') {
        const { display } = measureHeights();
        if (display > 0) {
          iframe.style.height = `${display}px`;
          setContentHeight(display);
        }
        return;
      }

      if (isPaginatedReport) {
        paginateA4();
        return;
      }

      const { display } = measureHeights();
      if (display > 0) {
        iframe.style.height = `${display}px`;
        lastMeasuredRef.current = display;
        lastPagesRef.current = 1;
        setContentHeight(display);
        setTotalPages(1);
      }
    }, [measureHeights, variant, paginateA4, isPaginatedReport]);

    const fitA4Width = useCallback(() => {
      const el = a4ContainerRef.current;
      if (!el) return;
      const pad = 16;
      const availW = el.clientWidth - pad * 2;
      if (availW <= 0) return;
      setA4Scale(Math.min(availW / pageWidthPx, 1));
    }, [pageWidthPx]);

    const thermalWidthPx = thermalPaperWidthPx(paperWidth);
    const fitThermalWidth = useCallback(() => {
      const el = thermalContainerRef.current;
      if (!el) return;
      const pad = 32;
      const availW = el.clientWidth - pad;
      if (availW <= 0) return;
      const fit = availW / thermalWidthPx;
      setThermalScale(Math.min(Math.max(fit, 0.85), 2.2));
    }, [thermalWidthPx]);

    const restoreParentFocus = useCallback(() => {
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        active.closest('[data-invoice-setup-form]') &&
        document.contains(active)
      ) {
        active.focus({ preventScroll: true });
      }
    }, []);

    const writeHtml = useCallback(
      (nextHtml: string) => {
        const iframe = iframeRef.current;
        const doc = iframe?.contentDocument;
        if (!doc) return;

        const safeHtml = nextHtml || '<!DOCTYPE html><html><head></head><body></body></html>';
        const isPaginatedReport = variant === 'a4' && safeHtml.includes('rpt-doc');

        if (!isPaginatedReport && readyRef.current && doc.body) {
          const css = extractStyleCss(safeHtml);
          if (css != null) {
            if (!styleElRef.current) {
              styleElRef.current = doc.createElement('style');
              doc.head.appendChild(styleElRef.current);
            }
            if (styleElRef.current.textContent !== css) {
              styleElRef.current.textContent = css;
            }
          }
          applyBodyAttrs(doc.body, extractBodyAttrs(safeHtml));
          clearA4SourceMarkup(doc);
          doc.body.innerHTML = extractBodyHtml(safeHtml);
          findMarksRef.current = [];
          findActiveRef.current = -1;
          syncHeight();
          if (variant === 'thermal') {
            Array.from(doc.images || []).forEach((img) => {
              if (!img.complete) img.addEventListener('load', syncHeight, { once: true });
            });
          }
          if (variant === 'a4' && !(scale != null && scale > 0)) {
            window.requestAnimationFrame(fitA4Width);
          }
          restoreParentFocus();
          return;
        }

        doc.open();
        doc.write(safeHtml);
        doc.close();
        clearA4SourceMarkup(doc);
        styleElRef.current = doc.querySelector('style');
        readyRef.current = true;
        findMarksRef.current = [];
        findActiveRef.current = -1;

        if (isPaginatedReport) {
          paginateA4();
        } else {
          syncHeight();
          if (variant === 'thermal') {
            Array.from(doc.images || []).forEach((img) => {
              if (!img.complete) img.addEventListener('load', syncHeight, { once: true });
            });
          }
        }
        if (variant === 'a4' && !(scale != null && scale > 0)) {
          window.requestAnimationFrame(fitA4Width);
        }
        restoreParentFocus();
      },
      [syncHeight, paginateA4, fitA4Width, variant, restoreParentFocus, scale]
    );

    useEffect(() => {
      readyRef.current = false;
      lastMeasuredRef.current = 0;
      lastPagesRef.current = 1;
      styleElRef.current = null;
    }, [variant, paperWidth, orientation]);

    useEffect(() => {
      if (isPaginatedReport) return;
      writeHtml(html);
    }, [html, isPaginatedReport, writeHtml]);

    useEffect(() => {
      if (!active || !isPaginatedReport) return;
      let cancelled = false;
      let tries = 0;
      const tick = () => {
        if (cancelled) return;
        const done = paginateA4();
        if (done) return;
        tries += 1;
        if (tries < 50) window.setTimeout(tick, 50);
      };
      const t = window.setTimeout(tick, 0);
      return () => {
        cancelled = true;
        window.clearTimeout(t);
      };
    }, [active, isPaginatedReport, html, orientation, paginateA4]);

    useEffect(() => {
      if (variant !== 'a4') return;
      if (scale != null && scale > 0) {
        setA4Scale(scale);
      } else {
        fitA4Width();
      }
    }, [variant, fitA4Width, scale, orientation]);

    useEffect(() => {
      if (variant !== 'a4') return;
      const el = a4ContainerRef.current;
      if (!el) return;
      if (scale != null && scale > 0) return;
      const observer = new ResizeObserver(() => fitA4Width());
      observer.observe(el);
      return () => observer.disconnect();
    }, [variant, fitA4Width, scale, orientation]);

    useEffect(() => {
      if (variant !== 'thermal') return;
      fitThermalWidth();
    }, [variant, fitThermalWidth, paperWidth]);

    useEffect(() => {
      if (variant !== 'thermal') return;
      const el = thermalContainerRef.current;
      if (!el) return;
      const observer = new ResizeObserver(() => fitThermalWidth());
      observer.observe(el);
      return () => observer.disconnect();
    }, [variant, fitThermalWidth]);

    useEffect(() => {
      if (variant !== 'a4') return;
      const page = Math.min(totalPages, Math.max(1, readCurrentPageFromScroll()));
      emitPageInfo(page, totalPages);
    }, [contentHeight, totalPages, variant, emitPageInfo, readCurrentPageFromScroll]);

    useEffect(() => {
      if (variant !== 'a4') return;
      const el = a4ContainerRef.current;
      if (el) {
        el.scrollTop = 0;
        el.scrollLeft = 0;
      }
      emitPageInfo(1, totalPages);
    }, [html, variant, orientation]); // eslint-disable-line react-hooks/exhaustive-deps -- reset page when HTML/orientation changes

    /**
     * A4 preview: allow text select/copy; forward wheel to outer scroll
     * (iframe pointer-events-auto would otherwise trap scroll).
     */
    useEffect(() => {
      if (variant !== 'a4') return;
      const iframe = iframeRef.current;
      if (!iframe) return;

      const STYLE_ID = 'print-preview-interact-style';
      const STYLE_CSS = `
.a4-preview-sheet { pointer-events: auto; }
body, .rpt-doc {
  -webkit-user-select: text;
  user-select: text;
}
`;

      let attachedDoc: Document | null = null;
      let onWheel: ((ev: WheelEvent) => void) | null = null;

      const detach = () => {
        if (!attachedDoc || !onWheel) return;
        attachedDoc.removeEventListener('wheel', onWheel);
        attachedDoc = null;
        onWheel = null;
      };

      const attach = () => {
        const doc = iframe.contentDocument;
        if (!doc?.body || !doc.head) return false;

        let style = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
        if (!style) {
          style = doc.createElement('style');
          style.id = STYLE_ID;
          doc.head.appendChild(style);
        }
        if (style.textContent !== STYLE_CSS) style.textContent = STYLE_CSS;

        if (attachedDoc === doc && onWheel) return true;
        detach();

        onWheel = (ev: WheelEvent) => {
          const parent = a4ContainerRef.current;
          if (!parent) return;
          let dx = ev.deltaX;
          let dy = ev.deltaY;
          // Shift+wheel → horizontal (common on mouse).
          if (ev.shiftKey && dx === 0 && dy !== 0) {
            dx = dy;
            dy = 0;
          }
          const maxX = Math.max(0, parent.scrollWidth - parent.clientWidth);
          const maxY = Math.max(0, parent.scrollHeight - parent.clientHeight);
          const canX =
            (dx < 0 && parent.scrollLeft > 0) || (dx > 0 && parent.scrollLeft < maxX);
          const canY =
            (dy < 0 && parent.scrollTop > 0) || (dy > 0 && parent.scrollTop < maxY);
          if (!canX && !canY) return;
          parent.scrollLeft += dx;
          parent.scrollTop += dy;
          ev.preventDefault();
        };

        doc.addEventListener('wheel', onWheel, { passive: false });
        attachedDoc = doc;
        return true;
      };

      const tryAttach = () => {
        attach();
      };

      iframe.addEventListener('load', tryAttach);
      tryAttach();
      const timers = [0, 50, 100, 250, 500, 1000].map((ms) => window.setTimeout(tryAttach, ms));

      return () => {
        iframe.removeEventListener('load', tryAttach);
        timers.forEach((id) => window.clearTimeout(id));
        detach();
      };
    }, [html, contentHeight, orientation, variant]);

    /** Preview-only row pick (e.g. Bill List lines dialog). */
    useEffect(() => {
      if (!onTableRowClick || variant !== 'a4') return;
      const iframe = iframeRef.current;
      if (!iframe) return;

      const STYLE_ID = 'print-preview-row-pick-style';
      const STYLE_CSS = `
table.rpt tbody tr:not(.totals) { cursor: pointer; }
table.rpt tbody tr:not(.totals):hover td { background: #e8f1ff !important; }
`;

      let attachedDoc: Document | null = null;
      let onClick: ((ev: MouseEvent) => void) | null = null;

      const detach = () => {
        if (!attachedDoc || !onClick) return;
        attachedDoc.removeEventListener('click', onClick);
        attachedDoc = null;
        onClick = null;
      };

      const attach = () => {
        const doc = iframe.contentDocument;
        if (!doc?.body || !doc.head) return false;

        let style = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
        if (!style) {
          style = doc.createElement('style');
          style.id = STYLE_ID;
          doc.head.appendChild(style);
        }
        if (style.textContent !== STYLE_CSS) style.textContent = STYLE_CSS;

        if (attachedDoc === doc && onClick) return true;
        detach();

        onClick = (ev: MouseEvent) => {
          const t = ev.target;
          if (!t || typeof (t as Node).nodeType !== 'number') return;
          const el = t as HTMLElement;
          if (typeof el.closest !== 'function') return;
          const row = el.closest('table.rpt tbody tr');
          if (!row || row.classList.contains('totals')) return;
          // Don't open detail when user was selecting text.
          const sel = doc.getSelection?.();
          if (sel && !sel.isCollapsed && (sel.toString() || '').trim()) return;
          const cells = Array.from(row.querySelectorAll('td')).map((td) =>
            (td.textContent || '').replace(/\s+/g, ' ').trim()
          );
          if (!cells.length) return;
          onTableRowClickRef.current?.(cells);
        };

        doc.addEventListener('click', onClick);
        attachedDoc = doc;
        return true;
      };

      const tryAttach = () => {
        attach();
      };

      iframe.addEventListener('load', tryAttach);
      tryAttach();
      const timers = [0, 50, 100, 250, 500, 1000].map((ms) => window.setTimeout(tryAttach, ms));

      return () => {
        iframe.removeEventListener('load', tryAttach);
        timers.forEach((id) => window.clearTimeout(id));
        detach();
      };
    }, [onTableRowClick, html, contentHeight, orientation, variant]);

    const iframeEl = (
      <iframe
        ref={iframeRef}
        key={
          isPaginatedReport
            ? `rpt-${orientation}-${html.length}`
            : variant === 'thermal'
              ? `thermal-${paperWidth}`
              : 'live-preview'
        }
        title={variant === 'thermal' ? 'Thermal receipt preview' : 'A4 document preview'}
        src={isPaginatedReport ? undefined : 'about:blank'}
        srcDoc={isPaginatedReport ? html : undefined}
        scrolling="no"
        onLoad={() => {
          if (isPaginatedReport) {
            paginateA4();
            return;
          }
          writeHtml(html);
        }}
        tabIndex={-1}
        className={
          variant === 'thermal'
            ? 'rounded-sm bg-white shadow-md pointer-events-none'
            : 'rounded-sm bg-white shadow-md pointer-events-auto'
        }
        style={
          variant === 'thermal'
            ? {
                width: `${thermalWidthPx}px`,
                minWidth: `${thermalWidthPx}px`,
                height: `${contentHeight}px`,
                border: 'none',
                display: 'block',
                overflow: 'hidden',
              }
            : {
                width: `${pageWidthPx}px`,
                height: `${contentHeight}px`,
                border: 'none',
                display: 'block',
                overflow: 'visible',
              }
        }
      />
    );

    if (variant === 'thermal') {
      return (
        <div
          ref={thermalContainerRef}
          className={cn(
            'flex h-full min-h-0 items-start justify-center overflow-y-auto overflow-x-hidden overscroll-contain rounded-md bg-muted/40 p-4',
            className
          )}
        >
          <div
            className="relative"
            style={{
              width: thermalWidthPx * thermalScale,
              height: contentHeight * thermalScale,
            }}
          >
            <div
              style={{
                width: thermalWidthPx,
                height: contentHeight,
                transform: `scale(${thermalScale})`,
                transformOrigin: 'top left',
              }}
            >
              {iframeEl}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        ref={a4ContainerRef}
        className={cn(
          'h-full min-h-0 w-full overflow-auto overscroll-contain rounded-md bg-neutral-200/70 p-3 dark:bg-neutral-950/50',
          className
        )}
        onScroll={syncScrollPage}
      >
        {/*
          Explicit scaled box (not CSS zoom): scrollWidth/Height stay correct for
          landscape + zoom so horizontal/vertical overflow scroll works.
          mx-auto centers when narrower than the viewport; when wider, used margins
          become 0 so left edge stays reachable.
        */}
        <div
          className="relative mx-auto"
          style={{
            width: pageWidthPx * effectiveScale,
            height: contentHeight * effectiveScale,
          }}
        >
          <div
            style={{
              width: pageWidthPx,
              height: contentHeight,
              transform: `scale(${effectiveScale})`,
              transformOrigin: 'top left',
            }}
          >
            {iframeEl}
          </div>
        </div>
      </div>
    );
  }
);

PrintPreviewFrame.displayName = 'PrintPreviewFrame';
