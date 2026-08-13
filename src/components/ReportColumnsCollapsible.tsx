import { ChevronDown } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';

export function ReportColumnsCollapsible({
  defs,
  visible,
  onToggle,
  open,
  onOpenChange,
}: {
  defs: { key: string; label: string; locked?: boolean }[];
  visible: string[];
  onToggle: (key: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center justify-between border-t border-border/50 pt-2.5 text-left text-xs text-muted-foreground hover:text-foreground"
        >
          <span>
            Columns
            <span className="tabular-nums">{` · ${visible.length}`}</span>
          </span>
          <ChevronDown
            className={cn('h-3.5 w-3.5 shrink-0 transition-transform', open && 'rotate-180')}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-2">
          {defs.map((c) => (
            <label
              key={c.key}
              className={cn(
                'flex items-center gap-1.5 text-xs',
                c.locked ? 'opacity-70' : 'cursor-pointer'
              )}
            >
              <Checkbox
                checked={visible.includes(c.key)}
                disabled={c.locked}
                onCheckedChange={() => onToggle(c.key)}
                className="h-3.5 w-3.5"
              />
              {c.label}
            </label>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
