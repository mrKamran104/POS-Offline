import { useMemo } from 'react';
import CreatableSelect from 'react-select/creatable';
import type { GroupBase } from 'react-select';
import {
  buildReactSelectStyles,
  reactSelectMenuProps,
  type StringOption,
} from '@/lib/reactSelectStyles';
import { ClearIndicator, DropdownIndicator } from '@/lib/reactSelectComponents';

type Props = {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  /** Enables the clear (×) control — e.g. No category / All categories. */
  clearOptionLabel?: string;
  emptyHint?: string;
};

/** Creatable select — pick existing or type a new value (react-select Creatable). */
export function CreatableCombobox({
  value,
  onChange,
  options,
  placeholder = 'Type or select…',
  disabled = false,
  className,
  clearOptionLabel,
  emptyHint = 'Type a new value or pick from the list',
}: Props) {
  const trimmed = value.trim();
  const hasValue = !!trimmed;

  const selectOptions = useMemo(
    () => options.map((o) => ({ value: o, label: o })),
    [options],
  );

  const selected = useMemo(() => {
    if (!trimmed) return null;
    return { value: trimmed, label: trimmed };
  }, [trimmed]);

  const styles = useMemo(() => buildReactSelectStyles(hasValue), [hasValue]);

  return (
    <CreatableSelect<StringOption, false, GroupBase<StringOption>>
      className={className}
      classNamePrefix="payilo-creatable"
      isDisabled={disabled}
      isClearable={!!clearOptionLabel}
      isSearchable
      placeholder={placeholder}
      options={selectOptions}
      value={selected}
      onChange={(opt) => onChange(opt?.value ?? '')}
      onCreateOption={(inputValue) => onChange(inputValue.trim())}
      formatCreateLabel={(inputValue) => `Create "${inputValue}"`}
      noOptionsMessage={() => emptyHint}
      createOptionPosition="first"
      components={{ DropdownIndicator, ClearIndicator }}
      styles={styles}
      {...reactSelectMenuProps}
      aria-label={clearOptionLabel}
    />
  );
}
