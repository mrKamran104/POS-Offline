import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type Props = {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Shown next to qty, e.g. Pcs */
  unitLabel?: string;
  /** `sm` for table cells */
  size?: 'md' | 'sm';
  className?: string;
};

/** Compact on-shelf qty in pieces (Model B). */
export function PhysicalQtyInputs({
  value,
  onChange,
  disabled,
  placeholder,
  unitLabel = 'Pcs',
  size = 'md',
  className,
}: Props) {
  const h = size === 'sm' ? 'h-8' : 'h-9';
  const inputCls = cn(
    h,
    'min-h-0 border-0 bg-transparent shadow-none rounded-none text-center tabular-nums focus-visible:ring-0 px-1',
    '[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none'
  );

  return (
    <div
      className={cn(
        'flex w-full min-w-0 overflow-hidden rounded-md border bg-background',
        h,
        disabled && 'opacity-60',
        className
      )}
    >
      <Input
        type="number"
        step="1"
        min={0}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? '0'}
        className={cn(inputCls, 'min-w-0 flex-1')}
        disabled={disabled}
        aria-label="On shelf"
      />
      <span className="flex shrink-0 items-center border-l px-1.5 text-[10px] font-semibold text-muted-foreground">
        {unitLabel}
      </span>
    </div>
  );
}
