import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { PrintPageOrientation } from '@/lib/print';
import { RectangleHorizontal, RectangleVertical } from 'lucide-react';

type Props = {
  value: PrintPageOrientation;
  onChange: (next: PrintPageOrientation) => void;
  disabled?: boolean;
  className?: string;
};

/** Single-icon Portrait ↔ Landscape toggle — shows current page shape. */
export function ReportOrientationToggle({ value, onChange, disabled, className }: Props) {
  const isLandscape = value === 'landscape';
  const next: PrintPageOrientation = isLandscape ? 'portrait' : 'landscape';

  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      disabled={disabled}
      className={cn(
        'h-7 w-7 border border-border/70 px-0 shadow-none',
        className
      )}
      title={isLandscape ? 'Switch to portrait' : 'Switch to landscape'}
      aria-label={isLandscape ? 'Switch to portrait' : 'Switch to landscape'}
      aria-pressed={isLandscape}
      onClick={() => onChange(next)}
    >
      {isLandscape ? (
        <RectangleHorizontal className="h-4 w-4" strokeWidth={1.75} />
      ) : (
        <RectangleVertical className="h-4 w-4" strokeWidth={1.75} />
      )}
    </Button>
  );
}
