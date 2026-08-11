import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ChevronLeft, ChevronRight } from 'lucide-react';

type Props = {
  currentPage: number;
  totalPages: number;
  disabled?: boolean;
  onPrev: () => void;
  onNext: () => void;
  onGoToPage: (page: number) => void;
};

/** Center toolbar control: Page [n] of [total] with prev/next. */
export function ReportPreviewPageNav({
  currentPage,
  totalPages,
  disabled,
  onPrev,
  onNext,
  onGoToPage,
}: Props) {
  const [pageDraft, setPageDraft] = useState(String(currentPage));

  useEffect(() => {
    setPageDraft(String(currentPage));
  }, [currentPage]);

  const commitPage = () => {
    const n = Number.parseInt(pageDraft.trim(), 10);
    if (!Number.isFinite(n) || n < 1) {
      setPageDraft(String(currentPage));
      return;
    }
    const target = Math.min(totalPages, Math.max(1, n));
    setPageDraft(String(target));
    onGoToPage(target);
  };

  const navDisabled = disabled || totalPages < 1;

  return (
    <div className="flex items-center justify-center gap-0.5">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 w-7 px-0"
        disabled={navDisabled || currentPage <= 1}
        onClick={onPrev}
        title="Previous page"
      >
        <ChevronLeft className="h-3.5 w-3.5" />
      </Button>
      <div className="flex items-center gap-1 text-[11px] tabular-nums text-muted-foreground">
        <span className="hidden sm:inline">Page</span>
        <Input
          value={pageDraft}
          onChange={(e) => setPageDraft(e.target.value.replace(/[^\d]/g, ''))}
          onBlur={commitPage}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitPage();
              (e.target as HTMLInputElement).blur();
            }
          }}
          disabled={navDisabled}
          className="h-7 w-10 border-border/80 bg-background px-1 text-center text-xs font-medium tabular-nums shadow-none"
          aria-label={`Page number, ${currentPage} of ${totalPages}`}
          inputMode="numeric"
        />
        <span className="whitespace-nowrap text-foreground/80">
          of <span className="min-w-[1ch] tabular-nums">{totalPages}</span>
        </span>
      </div>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 w-7 px-0"
        disabled={navDisabled || currentPage >= totalPages}
        onClick={onNext}
        title="Next page"
      >
        <ChevronRight className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
