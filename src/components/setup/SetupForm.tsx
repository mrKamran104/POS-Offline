import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { FormFieldTip } from '@/components/FormFieldTip';

export function SetupPanel({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('rounded-md border border-border bg-card overflow-hidden', className)}>
      <div className="border-b border-primary/15 bg-primary/[0.06] px-3 py-1.5">
        <h2 className="text-xs font-bold uppercase tracking-wide text-primary">{title}</h2>
        {description ? (
          <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground normal-case font-normal tracking-normal">
            {description}
          </p>
        ) : null}
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}

export function SetupField({
  label,
  children,
  hint,
  counter,
  counterAtLimit = false,
  error,
  className,
  htmlFor,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
  counter?: string;
  counterAtLimit?: boolean;
  error?: string;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-1 min-w-0', className)}>
      <div className="flex items-center justify-between gap-2 min-h-[16px]">
        <div className="flex items-center gap-1 min-w-0">
          <Label htmlFor={htmlFor} className="text-xs font-semibold text-foreground/80">
            {label}
          </Label>
          {hint ? <FormFieldTip text={hint} /> : null}
        </div>
        {counter ? (
          <span
            title={counter}
            className={cn(
              'shrink-0 whitespace-nowrap text-right text-[10px] tabular-nums',
              counterAtLimit ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'
            )}
          >
            {counter}
          </span>
        ) : null}
      </div>
      {children}
      {error ? (
        <p className="text-[10px] leading-snug text-destructive">{error}</p>
      ) : null}
    </div>
  );
}

/** Compact list toggle — invoice template sections. */
export function SetupToggleRow({
  label,
  hint,
  checked,
  onCheckedChange,
  disabled = false,
  id,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  disabled?: boolean;
  id?: string;
}) {
  const control = (
    <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
  );

  if (id) {
    return (
      <div
        className={cn(
          'flex items-center justify-between gap-3 py-2 border-b border-border/60 last:border-0 last:pb-0 first:pt-0',
          disabled && 'opacity-50'
        )}
      >
        <div className="min-w-0">
          <Label htmlFor={id} className="text-xs font-semibold text-foreground cursor-pointer">
            {label}
          </Label>
          {hint ? (
            <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground line-clamp-1">{hint}</p>
          ) : null}
        </div>
        <div className="shrink-0">{control}</div>
      </div>
    );
  }

  return (
    <label
      className={cn(
        'flex items-center justify-between gap-2 border-b border-border/70 px-2 py-1.5 last:border-0',
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-primary/[0.04]'
      )}
    >
      <span className="min-w-0">
        <span className="text-xs font-medium block">{label}</span>
        {hint ? <span className="text-[10px] text-muted-foreground">{hint}</span> : null}
      </span>
      {control}
    </label>
  );
}
