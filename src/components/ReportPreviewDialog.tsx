import { Printer } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { PrintPreviewFrame } from '@/components/PrintPreviewFrame';
import { openPrintDocument } from '@/lib/print/utils';
import { titleFromPrintHtml } from '@/lib/print/printFileTitle';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  html: string;
  /** Defaults to A4 report preview. Use thermal for shelf labels / receipts. */
  variant?: 'a4' | 'thermal';
  paperWidth?: '58mm' | '80mm';
};

/** On-screen preview — Print only after review. */
export function ReportPreviewDialog({
  open,
  onOpenChange,
  title,
  html,
  variant = 'a4',
  paperWidth = '80mm',
}: Props) {
  const handlePrint = () => {
    if (!html) return;
    openPrintDocument(html, titleFromPrintHtml(html, title));
  };

  const isThermal = variant === 'thermal';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={
          isThermal
            ? '!flex h-[min(92vh,880px)] max-h-[92vh] w-[min(420px,96vw)] max-w-[420px] flex-col gap-0 overflow-hidden p-0 sm:rounded-md'
            : '!flex h-[min(92vh,880px)] max-h-[92vh] w-[min(940px,96vw)] max-w-[940px] flex-col gap-0 overflow-hidden p-0 sm:rounded-md'
        }
      >
        <div className="shrink-0 space-y-1 px-4 py-3 pr-12 text-left">
          <DialogTitle className="text-base font-bold leading-tight text-foreground">{title}</DialogTitle>
          <DialogDescription className="text-[11px] text-muted-foreground">
            Preview before print — scroll to review; paper only when you click Print.
          </DialogDescription>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden border-y border-border/70 bg-muted/20 px-3 py-3">
          {html ? (
            <PrintPreviewFrame
              html={html}
              variant={variant}
              paperWidth={paperWidth}
              className="h-full min-h-[280px]"
            />
          ) : (
            <div className="flex h-full min-h-[200px] items-center justify-center rounded-md border bg-background text-sm text-muted-foreground">
              Nothing to preview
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
