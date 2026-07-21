import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/** CSS px at 96dpi ≈ A4 width (210mm) */
const A4_WIDTH_PX = 794;

type PrintPreviewVariant = 'thermal' | 'a4';

interface PrintPreviewFrameProps {
  html: string;
  variant: PrintPreviewVariant;
  paperWidth?: '58mm' | '80mm';
  className?: string;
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
export function PrintPreviewFrame({ html, variant, paperWidth = '80mm', className }: PrintPreviewFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const a4ContainerRef = useRef<HTMLDivElement>(null);
  const [contentHeight, setContentHeight] = useState(320);
  const [a4Scale, setA4Scale] = useState(0.85);
  const readyRef = useRef(false);
  const styleElRef = useRef<HTMLStyleElement | null>(null);
  const lastMeasuredRef = useRef(0);

  /** Measure intrinsic document height without iframe-size feedback loop. */
  const measureContentHeight = useCallback(() => {
    const iframe = iframeRef.current;
    const doc = iframe?.contentDocument;
    if (!iframe || !doc?.body) return 0;

    const htmlEl = doc.documentElement;
    const body = doc.body;
    const prev = {
      iframe: iframe.style.height,
      html: htmlEl.style.height,
      body: body.style.height,
      htmlOverflow: htmlEl.style.overflow,
      bodyOverflow: body.style.overflow,
    };

    iframe.style.height = '0px';
    htmlEl.style.height = 'auto';
    htmlEl.style.overflow = 'visible';
    body.style.height = 'auto';
    body.style.overflow = 'visible';

    const measured = Math.ceil(Math.max(body.scrollHeight, body.offsetHeight) + 4);

    iframe.style.height = prev.iframe;
    htmlEl.style.height = prev.html;
    htmlEl.style.overflow = prev.htmlOverflow;
    body.style.height = prev.body;
    body.style.overflow = prev.bodyOverflow;

    return measured > 0 ? measured : 0;
  }, []);

  const syncHeight = useCallback(() => {
    const measured = measureContentHeight();
    if (measured <= 0) return;
    if (Math.abs(lastMeasuredRef.current - measured) <= 1) return;
    lastMeasuredRef.current = measured;
    setContentHeight(measured);
  }, [measureContentHeight]);

  const fitA4Width = useCallback(() => {
    const el = a4ContainerRef.current;
    if (!el) return;
    const pad = 16;
    const availW = el.clientWidth - pad * 2;
    if (availW <= 0) return;
    setA4Scale(Math.min(availW / A4_WIDTH_PX, 1));
  }, []);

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
        syncHeight();
        if (variant === 'a4') {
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
      syncHeight();
      if (variant === 'a4') {
        window.requestAnimationFrame(fitA4Width);
      }
      restoreParentFocus();
    },
    [syncHeight, fitA4Width, variant, restoreParentFocus]
  );

  useEffect(() => {
    readyRef.current = false;
    lastMeasuredRef.current = 0;
    styleElRef.current = null;
  }, [variant, paperWidth]);

  useEffect(() => {
    writeHtml(html);
    // One delayed remeasure for fonts/images — not repeated loops.
    const t = window.setTimeout(syncHeight, 120);
    return () => window.clearTimeout(t);
  }, [html, writeHtml, syncHeight]);

  useEffect(() => {
    if (variant !== 'a4') return;
    fitA4Width();
    const el = a4ContainerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => fitA4Width());
    observer.observe(el);
    return () => observer.disconnect();
  }, [variant, fitA4Width]);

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
              width: `${A4_WIDTH_PX}px`,
              height: `${contentHeight}px`,
              border: 'none',
              display: 'block',
              overflow: 'hidden',
              transform: `scale(${a4Scale})`,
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

  const scaledWidth = A4_WIDTH_PX * a4Scale;
  const scaledHeight = contentHeight * a4Scale;

  return (
    <div
      ref={a4ContainerRef}
      className={cn(
        'h-full min-h-0 w-full overflow-auto overscroll-contain rounded-md bg-muted/40 p-3',
        className
      )}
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
