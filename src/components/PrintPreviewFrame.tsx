import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;

type PrintPreviewVariant = 'thermal' | 'a4';

interface PrintPreviewFrameProps {
  html: string;
  variant: PrintPreviewVariant;
  paperWidth?: '58mm' | '80mm';
  className?: string;
}

export function PrintPreviewFrame({ html, variant, paperWidth = '80mm', className }: PrintPreviewFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const a4ContainerRef = useRef<HTMLDivElement>(null);
  const [contentHeight, setContentHeight] = useState(variant === 'thermal' ? 480 : A4_HEIGHT_PX);
  const [a4Scale, setA4Scale] = useState(0.7);

  const syncHeight = useCallback(() => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc?.body) return;
    const measured = Math.ceil(
      Math.max(doc.body.scrollHeight, doc.documentElement.scrollHeight, doc.body.offsetHeight) + 4
    );
    const next = variant === 'a4' ? Math.max(measured, A4_HEIGHT_PX) : measured;
    if (next > 0) setContentHeight(next);
  }, [variant]);

  const fitA4ToContainer = useCallback(() => {
    const el = a4ContainerRef.current;
    if (!el || contentHeight <= 0) return;
    const pad = 12;
    const availW = el.clientWidth - pad * 2;
    const availH = el.clientHeight - pad * 2;
    if (availW <= 0 || availH <= 0) return;
    const scaleW = availW / A4_WIDTH_PX;
    const scaleH = availH / contentHeight;
    setA4Scale(Math.min(scaleW, scaleH, 1));
  }, [contentHeight]);

  useEffect(() => {
    syncHeight();
    const t1 = window.setTimeout(syncHeight, 50);
    const t2 = window.setTimeout(syncHeight, 250);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [html, syncHeight]);

  useEffect(() => {
    if (variant !== 'a4') return;
    fitA4ToContainer();
    const el = a4ContainerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(fitA4ToContainer);
    observer.observe(el);
    return () => observer.disconnect();
  }, [variant, fitA4ToContainer, html]);

  if (variant === 'thermal') {
    return (
      <div className={cn('flex h-full min-h-[200px] items-start justify-center overflow-hidden rounded-lg bg-zinc-100 p-4', className)}>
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
            maxHeight: '100%',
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
      className={cn('flex h-full min-h-[240px] w-full items-center justify-center overflow-hidden rounded-lg bg-zinc-100 p-3', className)}
    >
      <div
        style={{
          width: `${scaledWidth}px`,
          height: `${scaledHeight}px`,
          flexShrink: 0,
        }}
      >
        <iframe
          ref={iframeRef}
          title="A4 document preview"
          srcDoc={html}
          onLoad={() => {
            syncHeight();
            fitA4ToContainer();
          }}
          className="rounded-sm bg-white shadow-md"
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
