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
  A4_LONG_PX,
  A4_SHORT_PX,
  type PrintPageOrientation,
} from '@/lib/print/styles';
import {
  estimatePagesFromNaturalHeight,
  injectA4PreviewFeet,
  printablePageHeightPx,
} from '@/lib/print/pageFeet';

export { estimatePagesFromNaturalHeight } from '@/lib/print/pageFeet';

/** @deprecated Prefer a4PageSizePx — kept for callers expecting portrait width. */
export const A4_WIDTH_PX = A4_SHORT_PX;
/** @deprecated Prefer a4PageSizePx — kept for callers expecting portrait height. */
export const A4_HEIGHT_PX = A4_LONG_PX;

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
}

function extractBodyHtml(fullHtml: string): string {
  const match = fullHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return match ? match[1] : fullHtml;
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
    },
    ref
  ) {
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const a4ContainerRef = useRef<HTMLDivElement>(null);
    const [contentHeight, setContentHeight] = useState(320);
    const [totalPages, setTotalPages] = useState(1);
    const [a4Scale, setA4Scale] = useState(scale ?? 0.85);
    const readyRef = useRef(false);
    const styleElRef = useRef<HTMLStyleElement | null>(null);
    const lastMeasuredRef = useRef(0);
    const lastPagesRef = useRef(1);
    const onPageInfoRef = useRef(onPageInfo);
    onPageInfoRef.current = onPageInfo;
    const findMarksRef = useRef<HTMLElement[]>([]);
    const findActiveRef = useRef(-1);
    const findQueryRef = useRef('');
    const effectiveScaleRef = useRef(0.85);

    const { widthPx: pageWidthPx, heightPx: pageHeightPx } = a4PageSizePx(orientation);

    const effectiveScale = scale != null && scale > 0 ? scale : a4Scale;
    effectiveScaleRef.current = effectiveScale;
    const pageStepPx = totalPages > 0 ? (contentHeight * effectiveScale) / totalPages : contentHeight * effectiveScale;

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
      if (pageStepPx <= 0 || totalPages <= 1) return 1;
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

      iframe.style.height = '0px';
      htmlEl.style.height = 'auto';
      htmlEl.style.overflow = 'visible';
      body.style.height = 'auto';
      body.style.overflow = 'visible';

      // Natural content — drop CSS min-height so a short report isn't "one full A4 sheet" tall
      body.style.minHeight = '0px';
      const natural = Math.ceil(Math.max(body.scrollHeight, body.offsetHeight));

      body.style.minHeight = prev.bodyMin || '';
      const display = Math.ceil(Math.max(body.scrollHeight, body.offsetHeight, pageHeightPx) + 4);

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
    }, [pageHeightPx]);

    const syncHeight = useCallback(() => {
      const { display, natural } = measureHeights();
      if (display <= 0) return;
      const pageStep = printablePageHeightPx(orientation);
      const pages = estimatePagesFromNaturalHeight(natural, pageStep);
      const heightChanged = Math.abs(lastMeasuredRef.current - display) > 1;
      const pagesChanged = lastPagesRef.current !== pages;
      if (!heightChanged && !pagesChanged) return;
      lastMeasuredRef.current = display;
      lastPagesRef.current = pages;
      setContentHeight(display);
      setTotalPages(pages);
      if (variant === 'a4') {
        injectA4PreviewFeet(iframeRef.current?.contentDocument, orientation);
      }
    }, [measureHeights, orientation, variant]);

    const fitA4Width = useCallback(() => {
      const el = a4ContainerRef.current;
      if (!el) return;
      const pad = 16;
      const availW = el.clientWidth - pad * 2;
      if (availW <= 0) return;
      setA4Scale(Math.min(availW / pageWidthPx, 1));
    }, [pageWidthPx]);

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

        if (readyRef.current && doc.body) {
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
          doc.body.innerHTML = extractBodyHtml(safeHtml);
          findMarksRef.current = [];
          findActiveRef.current = -1;
          syncHeight();
          if (variant === 'a4' && !(scale != null && scale > 0)) {
            window.requestAnimationFrame(fitA4Width);
          }
          restoreParentFocus();
          return;
        }

        doc.open();
        doc.write(safeHtml);
        doc.close();
        styleElRef.current = doc.querySelector('style');
        readyRef.current = true;
        findMarksRef.current = [];
        findActiveRef.current = -1;
        syncHeight();
        if (variant === 'a4' && !(scale != null && scale > 0)) {
          window.requestAnimationFrame(fitA4Width);
        }
        restoreParentFocus();
      },
      [syncHeight, fitA4Width, variant, restoreParentFocus, scale]
    );

    useEffect(() => {
      readyRef.current = false;
      lastMeasuredRef.current = 0;
      lastPagesRef.current = 1;
      styleElRef.current = null;
    }, [variant, paperWidth, orientation]);

    useEffect(() => {
      writeHtml(html);
      // One delayed remeasure for fonts/images — not repeated loops.
      const t = window.setTimeout(syncHeight, 120);
      return () => window.clearTimeout(t);
    }, [html, writeHtml, syncHeight]);

    useEffect(() => {
      if (variant !== 'a4') return;
      if (scale != null && scale > 0) {
        setA4Scale(scale);
        return;
      }
      fitA4Width();
      const el = a4ContainerRef.current;
      if (!el) return;
      const observer = new ResizeObserver(() => fitA4Width());
      observer.observe(el);
      return () => observer.disconnect();
    }, [variant, fitA4Width, scale, orientation]);

    useEffect(() => {
      if (variant !== 'a4') return;
      const page = Math.min(totalPages, Math.max(1, readCurrentPageFromScroll()));
      emitPageInfo(page, totalPages);
    }, [contentHeight, totalPages, variant, emitPageInfo, readCurrentPageFromScroll]);

    useEffect(() => {
      if (variant !== 'a4') return;
      const el = a4ContainerRef.current;
      if (el) el.scrollTop = 0;
      emitPageInfo(1, totalPages);
    }, [html, variant, orientation]); // eslint-disable-line react-hooks/exhaustive-deps -- reset page when HTML/orientation changes
    const iframeEl = (
      <iframe
        ref={iframeRef}
        title={variant === 'thermal' ? 'Thermal receipt preview' : 'A4 document preview'}
        src="about:blank"
        scrolling="no"
        onLoad={() => {
          if (!readyRef.current) writeHtml(html);
          else syncHeight();
        }}
        tabIndex={-1}
        className={
          variant === 'thermal'
            ? 'rounded-sm bg-white shadow-md pointer-events-none'
            : 'bg-white shadow-md pointer-events-none'
        }
        style={
          variant === 'thermal'
            ? {
                width: paperWidth,
                minWidth: paperWidth,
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
                overflow: 'hidden',
                transform: `scale(${effectiveScale})`,
                transformOrigin: 'top left',
              }
        }
      />
    );

    if (variant === 'thermal') {
      return (
        <div
          className={cn(
            'flex h-full min-h-0 items-start justify-center overflow-y-auto overflow-x-hidden overscroll-contain rounded-md bg-muted/40 p-4',
            className
          )}
        >
          {iframeEl}
        </div>
      );
    }

    const scaledWidth = pageWidthPx * effectiveScale;
    const scaledHeight = contentHeight * effectiveScale;

    return (
      <div
        ref={a4ContainerRef}
        className={cn(
          'h-full min-h-0 w-full overflow-auto overscroll-contain rounded-md bg-muted/40 p-3',
          className
        )}
        onScroll={syncScrollPage}
      >
        <div
          className="mx-auto"
          style={{
            width: `${scaledWidth}px`,
            height: `${scaledHeight}px`,
          }}
        >
          {iframeEl}
        </div>
      </div>
    );
  }
);

PrintPreviewFrame.displayName = 'PrintPreviewFrame';
