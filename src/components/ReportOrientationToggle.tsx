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

/** Compact Portrait / Landscape toggle for report studio toolbars. */
export function ReportOrientationToggle({ value, onChange, disabled, className }: Props) {
  return (
    <div
      className={cn(
        'inline-flex items-center overflow-hidden rounded-md border border-border/70',
        className
      )}
      role="group"
      aria-label="Page orientation"
    >
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={disabled}
        className={cn(
          'h-7 w-7 rounded-none px-0',
          value === 'portrait' && 'bg-muted'
        )}
        title="Portrait"
        aria-pressed={value === 'portrait'}
        onClick={() => onChange('portrait')}
      >
        <RectangleVertical className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={disabled}
        className={cn(
          'h-7 w-7 rounded-none px-0',
          value === 'landscape' && 'bg-muted'
        )}
        title="Landscape"
        aria-pressed={value === 'landscape'}
        onClick={() => onChange('landscape')}
      >
        <RectangleHorizontal className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
