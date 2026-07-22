import { useMemo } from 'react';
import Select from 'react-select';
import type { GroupBase } from 'react-select';
import {
  buildReactSelectStyles,
  reactSelectMenuProps,
  type StringOption,
} from '@/lib/reactSelectStyles';
import { reactSelectComponents } from '@/lib/reactSelectComponents';

type SelectOption = { value: string; label: string };

type Props = {
  value: string;
  onChange: (value: string) => void;
  options: string[] | SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  isSearchable?: boolean;
  variant?: 'default' | 'filter';
};

function normalizeOptions(options: string[] | SelectOption[]): SelectOption[] {
  if (options.length === 0) return [];
  if (typeof options[0] === 'string') {
    return (options as string[]).map((o) => ({ value: o, label: o }));
  }
  return options as SelectOption[];
}

/** Single react-select — pick one option, no clear button. */
export function AppSelect({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  disabled = false,
  className,
  isSearchable = false,
  variant = 'default',
}: Props) {
  const trimmed = value.trim();
  const hasValue = !!trimmed;

  const selectOptions = useMemo(() => normalizeOptions(options), [options]);

  const selected = useMemo(() => {
    if (!trimmed) return null;
    return selectOptions.find((o) => o.value === trimmed) ?? { value: trimmed, label: trimmed };
  }, [trimmed, selectOptions]);

  const styles = useMemo(
    () => buildReactSelectStyles(hasValue, variant),
    [hasValue, variant],
  );

  return (
    <div className={className}>
      <Select<StringOption, false, GroupBase<StringOption>>
        className="w-full"
        classNamePrefix="payilo-select"
        isDisabled={disabled}
        isClearable={false}
        isSearchable={isSearchable}
        placeholder={placeholder}
        options={selectOptions}
        value={selected}
        onChange={(opt) => onChange(opt?.value ?? '')}
        components={reactSelectComponents}
        styles={styles}
        {...reactSelectMenuProps}
      />
    </div>
  );
}
