import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Printer, Search, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  PrintPreviewFrame,
  type PrintPreviewFindResult,
  type PrintPreviewHandle,
} from '@/components/PrintPreviewFrame';
import { htmlFromPreview, titleFromPrintHtml, type PrintPageOrientation } from '@/lib/print';
import { ReportPreviewPageNav } from '@/components/ReportPreviewPageNav';
import { ReportOrientationToggle } from '@/components/ReportOrientationToggle';
import { openPrintDocument } from '@/lib/print/utils';
import { cn } from '@/lib/utils';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  html: string;
  /** Defaults to A4 report preview. Use thermal for shelf labels / receipts. */
  variant?: 'a4' | 'thermal';
  paperWidth?: '58mm' | '80mm';
  /** A4 only — when set, shows portrait/landscape toggle. */
  orientation?: PrintPageOrientation;
  onOrientationChange?: (next: PrintPageOrientation) => void;
  /** A4 preview zoom (default 1 = 100%, same as report studio). */
  scale?: number;
  /** Show a rendering state instead of "Nothing to preview". */
  loading?: boolean;
  /** Called after the print dialog/job is sent (not when merely opening preview). */
  onPrinted?: () => void;
};

/** On-screen preview — Print only after review. */
export function ReportPreviewDialog({
  open,
  onOpenChange,
  title,
  html,
  variant = 'a4',
  paperWidth = '80mm',
  orientation = 'portrait',
  onOrientationChange,
  scale = 1,
  loading = false,
  onPrinted,
}: Props) {
  const previewRef = useRef<PrintPreviewHandle>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const [previewPages, setPreviewPages] = useState({ currentPage: 1, totalPages: 1 });
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findInfo, setFindInfo] = useState<PrintPreviewFindResult>({ matchCount: 0, activeIndex: 0 });

  const isThermal = variant === 'thermal';
  const showOrientation = !isThermal && !!onOrientationChange;

  const closePreviewFind = useCallback(() => {
    setFindOpen(false);
    setFindQuery('');
    previewRef.current?.clearFind();
    setFindInfo({ matchCount: 0, activeIndex: 0 });
  }, []);

  const openPreviewFind = useCallback(() => {
    setFindOpen(true);
    window.requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
  }, []);

  const runPreviewFind = useCallback((query: string) => {
    const q = query.trim();
    if (!q) {
      previewRef.current?.clearFind();
      setFindInfo({ matchCount: 0, activeIndex: 0 });
      return;
    }
    const result = previewRef.current?.find(q) ?? { matchCount: 0, activeIndex: 0 };
    setFindInfo(result);
  }, []);

  useEffect(() => {
    if (!open) {
      setPreviewPages({ currentPage: 1, totalPages: 1 });
      closePreviewFind();
    }
  }, [open, closePreviewFind]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (!open || !findOpen || isThermal) return;
      runPreviewFind(findQuery);
    }, 120);
    return () => window.clearTimeout(t);
  }, [findQuery, html, findOpen, open, isThermal, runPreviewFind]);

  useEffect(() => {
    if (!open || isThermal) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        const t = e.target;
        if (t instanceof HTMLElement && t.closest('textarea, [contenteditable="true"]')) return;
        e.preventDefault();
        openPreviewFind();
        return;
      }
      if (e.key === 'Escape' && findOpen) {
        e.preventDefault();
        closePreviewFind();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isThermal, findOpen, openPreviewFind, closePreviewFind]);

  const handlePrint = () => {
    if (!html) return;
    const ok = openPrintDocument(htmlFromPreview(previewRef.current, html), titleFromPrintHtml(html, title));
    if (ok) onPrinted?.();
  };

  const scrollPreviewPage = (page: number) => {
    previewRef.current?.scrollToPage(page);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={
          isThermal
            ? '!flex h-[min(92vh,880px)] max-h-[92vh] w-[min(520px,96vw)] max-w-[520px] flex-col gap-0 overflow-hidden p-0 sm:rounded-md'
            : '!flex h-[min(92vh,880px)] max-h-[92vh] w-[min(940px,96vw)] max-w-[940px] flex-col gap-0 overflow-hidden p-0 sm:rounded-md'
        }
      >
        <div className="shrink-0 space-y-1 border-b border-border/70 px-4 py-3 pr-12 text-left">
          <DialogTitle className="text-base font-bold leading-tight text-foreground">{title}</DialogTitle>
          <DialogDescription className="text-[11px] text-muted-foreground">
            Preview before print — page controls, find (Ctrl+F), then Print.
          </DialogDescription>
        </div>

        {!isThermal && html ? (
          <div className="grid h-9 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-border/70 bg-card px-2">
            <div className="min-w-0" />
            <ReportPreviewPageNav
              currentPage={previewPages.currentPage}
              totalPages={previewPages.totalPages}
              disabled={!html}
              onPrev={() => scrollPreviewPage(previewPages.currentPage - 1)}
              onNext={() => scrollPreviewPage(previewPages.currentPage + 1)}
              onGoToPage={scrollPreviewPage}
            />
            <div className="flex min-w-0 items-center justify-end gap-0.5">
              {showOrientation ? (
                <>
                  <ReportOrientationToggle
                    value={orientation}
                    onChange={onOrientationChange}
                    disabled={!html}
                  />
                  <div className="mx-0.5 hidden h-4 w-px bg-border sm:block" />
                </>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className={cn('h-7 w-7 px-0', findOpen && 'bg-muted')}
                disabled={!html}
                onClick={() => (findOpen ? closePreviewFind() : openPreviewFind())}
                title="Find in report (Ctrl+F)"
              >
                <Search className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        ) : null}

        <div className="relative min-h-0 flex-1 overflow-hidden border-b border-border/70 bg-neutral-200/70 dark:bg-neutral-950/50 p-3">
          {!isThermal && findOpen ? (
            <div className="absolute right-3 top-3 z-20 flex items-center gap-1 rounded-md border border-border/80 bg-card px-1.5 py-1 shadow-md">
              <Input
                ref={findInputRef}
                value={findQuery}
                onChange={(e) => setFindQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (!findQuery.trim()) return;
                    let result: PrintPreviewFindResult | undefined;
                    if (!findInfo.matchCount) {
                      result = previewRef.current?.find(findQuery);
                    } else {
                      result = e.shiftKey
                        ? previewRef.current?.findPrev()
                        : previewRef.current?.findNext();
                    }
                    if (result) setFindInfo(result);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    closePreviewFind();
                  }
                }}
                placeholder="Find in report"
                className="h-7 w-44 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-0"
                aria-label="Find in report"
              />
              <span className="min-w-[2.75rem] shrink-0 text-center text-[10px] tabular-nums text-muted-foreground">
                {findQuery.trim()
                  ? findInfo.matchCount
                    ? `${findInfo.activeIndex}/${findInfo.matchCount}`
                    : '0/0'
                  : '—'}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 w-7 shrink-0 px-0"
                disabled={!findQuery.trim() || findInfo.matchCount === 0}
                onClick={() => {
                  const result = previewRef.current?.findPrev();
                  if (result) setFindInfo(result);
                }}
                title="Previous match"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 w-7 shrink-0 px-0"
                disabled={!findQuery.trim() || findInfo.matchCount === 0}
                onClick={() => {
                  const result = previewRef.current?.findNext();
                  if (result) setFindInfo(result);
                }}
                title="Next match"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 w-7 shrink-0 px-0"
                onClick={closePreviewFind}
                title="Close find"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : null}

          {html ? (
            <PrintPreviewFrame
              key={`${variant}-${paperWidth}`}
              ref={previewRef}
              html={html}
              variant={variant}
              paperWidth={paperWidth}
              scale={isThermal ? undefined : scale}
              active={open}
              className="h-full min-h-0 rounded-sm bg-transparent"
              orientation={isThermal ? undefined : orientation}
              onPageInfo={isThermal ? undefined : setPreviewPages}
            />
          ) : (
            <div className="flex h-full min-h-[200px] items-center justify-center rounded-md border bg-background text-sm text-muted-foreground">
              {loading ? 'Rendering preview…' : 'Nothing to preview'}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-row justify-end gap-2 px-4 py-3">
          <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button type="button" size="sm" className="h-8 font-semibold" onClick={handlePrint} disabled={!html}>
            <Printer className="mr-1.5 h-3.5 w-3.5" />
            Print
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
