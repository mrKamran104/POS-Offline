import { ChevronDown, X } from 'lucide-react';
import { components, type ClearIndicatorProps, type DropdownIndicatorProps, type GroupBase } from 'react-select';
import type { StringOption } from '@/lib/reactSelectStyles';

type IndicatorProps = DropdownIndicatorProps<StringOption, false, GroupBase<StringOption>>;

function DropdownIndicator(props: IndicatorProps) {
  return (
    <components.DropdownIndicator {...props}>
      <ChevronDown className="h-4 w-4 shrink-0 opacity-50" strokeWidth={1.75} aria-hidden />
    </components.DropdownIndicator>
  );
}

function ClearIndicator(props: ClearIndicatorProps<StringOption, false, GroupBase<StringOption>>) {
  return (
    <components.ClearIndicator {...props}>
      <X className="h-3.5 w-3.5 shrink-0 opacity-50" strokeWidth={1.75} aria-hidden />
    </components.ClearIndicator>
  );
}

export const reactSelectComponents = {
  DropdownIndicator,
  ClearIndicator,
};
