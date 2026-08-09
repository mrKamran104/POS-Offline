import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import Select from 'react-select';
import type { GroupBase } from 'react-select';
import {
  buildReactSelectStyles,
  reactSelectMenuProps,
  type StringOption,
} from '@/lib/reactSelectStyles';
import { reactSelectComponents } from '@/lib/reactSelectComponents';
import { cn } from '@/lib/utils';

type SelectOption = { value: string; label: string };

const SelectMenuPortalContext = createContext<HTMLElement | null>(null);

function isReactSelectNode(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest('[class*="payilo-select"]') || target.closest('#payilo-select-menu-portal')
  );
}

/** Prevent Radix dialog from swallowing clicks on react-select menus (body-portaled). */
export function dialogSelectOutsideGuard(e: Event) {
  if (isReactSelectNode(e.target)) {
    e.preventDefault();
  }
}

/**
 * Marks dialog scroll areas. AppSelect always portals the menu to document.body
 * (high z-index); this context still bumps stacking for the control itself.
 */
export function DialogSelectPortal({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  return (
    <div ref={setContainer} className={className}>
      <SelectMenuPortalContext.Provider value={container}>{children}</SelectMenuPortalContext.Provider>
    </div>
  );
}

type Props = {
  value: string;
  onChange: (value: string) => void;
  options: string[] | SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  isSearchable?: boolean;
  variant?: 'default' | 'filter';
  size?: 'default' | 'sm';
  /** Override menu portal target (default: document.body). */
  menuPortalTarget?: HTMLElement | null;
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
  size = 'default',
  menuPortalTarget,
}: Props) {
  const inDialog = useContext(SelectMenuPortalContext) != null;
  const trimmed = value.trim();
  const hasValue = !!trimmed;

  const selectOptions = useMemo(() => normalizeOptions(options), [options]);

  const selected = useMemo(() => {
    if (!trimmed) return null;
    return selectOptions.find((o) => o.value === trimmed) ?? { value: trimmed, label: trimmed };
  }, [trimmed, selectOptions]);

  const styles = useMemo(
    () => buildReactSelectStyles(hasValue, variant, size),
    [hasValue, variant, size]
  );

  // Always body-portal so overflow:hidden / scroll parents never clip the menu.
  // Dialogs must wire dialogSelectOutsideGuard on pointer/interact/focus outside.
  const portalTarget =
    menuPortalTarget !== undefined
      ? menuPortalTarget
      : reactSelectMenuProps.menuPortalTarget;

  return (
    <div className={cn(className, inDialog && 'relative z-[600]')}>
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
        menuPortalTarget={portalTarget}
        menuPosition={reactSelectMenuProps.menuPosition}
        menuPlacement={reactSelectMenuProps.menuPlacement}
        menuShouldBlockScroll={inDialog}
      />
    </div>
  );
}
