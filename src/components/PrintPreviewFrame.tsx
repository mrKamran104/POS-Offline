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

/**
 * Live HTML preview.
 * A4: scale to fit container WIDTH only, then scroll vertically
 * (height-fitting made long reports unreadable).
 */
export function PrintPreviewFrame({ html, variant, paperWidth = '80mm', className }: PrintPreviewFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const a4ContainerRef = useRef<HTMLDivElement>(null);
  const [contentHeight, setContentHeight] = useState(600);
  const [a4Scale, setA4Scale] = useState(0.85);

  const syncHeight = useCallback(() => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc?.body) return;
    const measured = Math.ceil(
      Math.max(
        doc.body.scrollHeight,
        doc.documentElement.scrollHeight,
        doc.body.offsetHeight,
        doc.documentElement.offsetHeight
      ) + 8
    );
    if (measured > 0) setContentHeight(measured);
  }, []);

  const fitA4Width = useCallback(() => {
    const el = a4ContainerRef.current;
    if (!el) return;
    const pad = 16;
    const availW = el.clientWidth - pad * 2;
    if (availW <= 0) return;
    // Fit width; never upscale past 1
    setA4Scale(Math.min(availW / A4_WIDTH_PX, 1));
  }, []);

  useEffect(() => {
    syncHeight();
    const t1 = window.setTimeout(syncHeight, 60);
    const t2 = window.setTimeout(syncHeight, 280);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [html, syncHeight]);

  useEffect(() => {
    if (variant !== 'a4') return;
    fitA4Width();
    const el = a4ContainerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => fitA4Width());
    observer.observe(el);
    return () => observer.disconnect();
  }, [variant, fitA4Width, html]);

  if (variant === 'thermal') {
    return (
      <div
        className={cn(
          'flex h-full min-h-[200px] items-start justify-center overflow-auto rounded-md bg-muted/40 p-4',
          className
        )}
      >
        <iframe
          ref={iframeRef}
          title="Thermal receipt preview"
          srcDoc={html}
          onLoad={syncHeight}
          className="rounded-sm bg-white shadow-md"
          style={{
            width: paperWidth,
            minWidth: paperWidth,
            height: `${contentHeight}px`,
            border: 'none',
            display: 'block',
          }}
        />
      </div>
    );
  }

  const scaledWidth = A4_WIDTH_PX * a4Scale;
  const scaledHeight = contentHeight * a4Scale;

  return (
    <div
      ref={a4ContainerRef}
      className={cn(
        'h-full min-h-0 w-full overflow-auto rounded-md bg-muted/40 p-3',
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
        <iframe
          ref={iframeRef}
          title="A4 document preview"
          srcDoc={html}
          onLoad={() => {
            syncHeight();
            window.requestAnimationFrame(fitA4Width);
          }}
          className="bg-white shadow-md"
          style={{
            width: `${A4_WIDTH_PX}px`,
            height: `${contentHeight}px`,
            border: 'none',
            display: 'block',
            transform: `scale(${a4Scale})`,
            transformOrigin: 'top left',
          }}
        />
      </div>
    </div>
  );
}
