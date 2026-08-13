import { useMemo, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import {
  ReportFilterField,
  reportFilterInputClass,
  reportFilterSearchInputClass,
} from '@/components/ReportStudioAsideLayout';

const SEARCH_AFTER = 8;

export function ReportMultiFilter({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const summary =
    selected.length === 0 ? 'All' : selected.length === 1 ? selected[0] : `${selected.length} selected`;
  const showSearch = options.length >= SEARCH_AFTER;
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => opt.toLowerCase().includes(q));
  }, [options, query]);
  const toggle = (value: string, on: boolean) => {
    if (on) onChange([...selected, value]);
    else onChange(selected.filter((v) => v !== value));
  };
  return (
    <ReportFilterField label={label}>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery('');
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              reportFilterInputClass,
              'flex w-full items-center justify-between rounded-md border border-input bg-background px-3 text-left font-normal'
            )}
          >
            <span className="min-w-0 truncate">{summary}</span>
            <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[288px] p-1">
          {showSearch ? (
            <div className="relative px-1 pb-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search…"
                className={reportFilterSearchInputClass}
              />
            </div>
          ) : null}
          <button
            type="button"
            className="flex w-full items-center rounded-sm px-2 py-1.5 text-left text-xs hover:bg-muted"
            onClick={() => onChange([])}
          >
            All
          </button>
          <div className="app-h-scroll max-h-56">
            {visible.map((opt) => (
              <label
                key={opt}
                className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-xs hover:bg-muted"
              >
                <Checkbox
                  checked={selected.includes(opt)}
                  onCheckedChange={(v) => toggle(opt, v === true)}
                  className="h-3.5 w-3.5"
                />
                <span className="min-w-0 truncate">{opt}</span>
              </label>
            ))}
            {!visible.length ? (
              <p className="px-2 py-1.5 text-xs text-muted-foreground">No values</p>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
    </ReportFilterField>
  );
}
