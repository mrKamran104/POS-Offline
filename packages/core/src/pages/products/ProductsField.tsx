import { Label } from '@/components/ui/label';
import { FormFieldTip } from '@/components/FormFieldTip';
import { cn } from '@/lib/utils';

export function ProductsField({
  label,
  tip,
  trailing,
  children,
  className,
}: {
  label: string;
  tip?: string;
  trailing?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-1 min-w-0', className)}>
      <div className="flex items-center justify-between gap-2 min-h-[16px]">
        <div className="flex items-center gap-1 min-w-0">
          <Label className="text-xs font-semibold text-foreground/80 whitespace-nowrap">{label}</Label>
          {tip ? <FormFieldTip text={tip} /> : null}
        </div>
        {trailing}
      </div>
      {children}
    </div>
  );
}
