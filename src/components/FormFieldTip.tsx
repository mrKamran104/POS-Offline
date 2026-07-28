import { Info } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

type Props = {
  text: string;
  /** Tooltip placement — default top */
  side?: 'top' | 'right' | 'bottom' | 'left';
};

/** Compact ℹ️ next to a field label — keeps forms clean vs inline hint paragraphs. */
export function FormFieldTip({ text, side = 'top' }: Props) {
  if (!text.trim()) return null;
  return (
    <Tooltip delayDuration={200}>
      <TooltipTrigger asChild>
        <button
          type="button"
          tabIndex={-1}
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground/70 hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          aria-label="Field help"
        >
          <Info className="h-3 w-3" />
        </button>
      </TooltipTrigger>
      <TooltipContent
        side={side}
        className="max-w-[260px] text-xs font-normal normal-case leading-snug"
      >
        {text}
      </TooltipContent>
    </Tooltip>
  );
}
