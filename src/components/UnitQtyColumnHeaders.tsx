import { Info } from 'lucide-react';
import { TableHead } from '@/components/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import {
  LOOSE_COLUMN_HELP,
  LOOSE_COLUMN_LABEL,
  UNITS_COLUMN_HELP,
  UNITS_COLUMN_LABEL,
} from '@/lib/looseStock';

type HelpKind = 'units' | 'loose';

const HELP_TEXT: Record<HelpKind, string> = {
  units: UNITS_COLUMN_HELP,
  loose: LOOSE_COLUMN_HELP,
};

type HeadProps = {
  className?: string;
  withHelp?: boolean;
};

export function UnitQtyHelpIcon({
  kind,
  className,
}: {
  kind: HelpKind;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex shrink-0 rounded-full text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-ring',
            className
          )}
          aria-label={kind === 'units' ? 'Units help' : 'Loose quantity help'}
        >
          <Info className="h-3.5 w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        className="max-w-xs text-xs font-normal normal-case leading-snug"
      >
        {HELP_TEXT[kind]}
      </TooltipContent>
    </Tooltip>
  );
}

export function UnitsTableHead({ className, withHelp = true }: HeadProps) {
  return (
    <TableHead className={cn('h-8 text-xs text-center', className)}>
      <span className="inline-flex items-center justify-center gap-1">
        {UNITS_COLUMN_LABEL}
        {withHelp ? <UnitQtyHelpIcon kind="units" /> : null}
      </span>
    </TableHead>
  );
}

export function LooseTableHead({ className, withHelp = true }: HeadProps) {
  return (
    <TableHead className={cn('h-8 text-xs text-center', className)}>
      <span className="inline-flex items-center justify-center gap-1">
        {LOOSE_COLUMN_LABEL}
        {withHelp ? <UnitQtyHelpIcon kind="loose" /> : null}
      </span>
    </TableHead>
  );
}
