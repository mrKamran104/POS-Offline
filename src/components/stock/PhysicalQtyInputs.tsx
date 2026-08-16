import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { LOOSE_COLUMN_LABEL, UNITS_COLUMN_LABEL } from '@/lib/looseStock';

type Props = {
  pack: string;
  loose: string;
  onPackChange: (value: string) => void;
  onLooseChange: (value: string) => void;
  stripMode: boolean;
  disabled?: boolean;
  packPlaceholder?: string;
  loosePlaceholder?: string;
  /** Shown on simple (non pack/loose) qty, e.g. Pcs */
  unitLabel?: string;
  /** `sm` for table cells */
  size?: 'md' | 'sm';
  className?: string;
};

/** One compact on-shelf control: qty + unit, or Pack + Loose in a single bar. */
export function PhysicalQtyInputs({
  pack,
  loose,
  onPackChange,
  onLooseChange,
  stripMode,
  disabled,
  packPlaceholder,
  loosePlaceholder,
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
  const suffixCls =
    'flex shrink-0 items-center border-l px-1.5 text-[10px] font-semibold text-muted-foreground';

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
        value={pack}
        onChange={(e) => onPackChange(e.target.value)}
        placeholder={packPlaceholder ?? '0'}
        className={cn(inputCls, 'min-w-0 flex-1')}
        disabled={disabled}
        aria-label={stripMode ? UNITS_COLUMN_LABEL : 'On shelf'}
      />
      <span className={suffixCls}>{stripMode ? UNITS_COLUMN_LABEL : unitLabel}</span>
      {stripMode ? (
        <>
          <Input
            type="number"
            step="1"
            min={0}
            value={loose}
            onChange={(e) => onLooseChange(e.target.value)}
            placeholder={loosePlaceholder ?? '0'}
            className={cn(inputCls, 'min-w-0 flex-1 border-l')}
            disabled={disabled}
            aria-label={LOOSE_COLUMN_LABEL}
          />
          <span className={suffixCls}>{LOOSE_COLUMN_LABEL}</span>
        </>
      ) : null}
    </div>
  );
}
