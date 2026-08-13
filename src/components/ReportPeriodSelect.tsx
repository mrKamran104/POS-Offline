import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { ReportPeriodPreset } from '@/lib/reportPeriodRange';
import { ReportFilterField } from '@/components/ReportStudioAsideLayout';

type Props = {
  preset: ReportPeriodPreset;
  onPresetChange: (preset: ReportPeriodPreset) => void;
  customStart: string;
  customEnd: string;
  onCustomStartChange: (value: string) => void;
  onCustomEndChange: (value: string) => void;
  /** Prefix for From/To input ids (avoids duplicate ids across tabs). */
  idPrefix?: string;
  className?: string;
  /** Report studio uses h-9 text-sm; audit bar uses h-9 default. */
  size?: 'sm' | 'md';
};

/** Period preset + optional custom From/To — shared across report filters. */
export function ReportPeriodSelect({
  preset,
  onPresetChange,
  customStart,
  customEnd,
  onCustomStartChange,
  onCustomEndChange,
  idPrefix = 'report',
  className,
  size = 'sm',
}: Props) {
  const triggerClass = size === 'sm' ? 'h-9 text-sm' : 'h-9';
  const inputClass = size === 'sm' ? 'h-9 text-sm' : 'h-9';

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <ReportFilterField label="Period">
        <Select value={preset} onValueChange={(v) => onPresetChange(v as ReportPeriodPreset)}>
          <SelectTrigger className={triggerClass} aria-label="Period">
            <SelectValue placeholder="Period" />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="yesterday">Yesterday</SelectItem>
            <SelectItem value="week">Last 7 Days</SelectItem>
            <SelectItem value="month">This Month</SelectItem>
            <SelectItem value="lastMonth">Last Month</SelectItem>
            <SelectItem value="year">This Year</SelectItem>
            <SelectItem value="custom">Custom Range</SelectItem>
          </SelectContent>
        </Select>
      </ReportFilterField>
      {preset === 'custom' && (
        <div className="grid grid-cols-2 gap-2">
          <ReportFilterField label="From" htmlFor={`${idPrefix}From`}>
            <Input
              id={`${idPrefix}From`}
              type="date"
              value={customStart}
              onChange={(e) => onCustomStartChange(e.target.value)}
              className={inputClass}
            />
          </ReportFilterField>
          <ReportFilterField label="To" htmlFor={`${idPrefix}To`}>
            <Input
              id={`${idPrefix}To`}
              type="date"
              value={customEnd}
              onChange={(e) => onCustomEndChange(e.target.value)}
              className={inputClass}
            />
          </ReportFilterField>
        </div>
      )}
    </div>
  );
}
