import type { StylesConfig } from 'react-select';

export type StringOption = { value: string; label: string };

export function buildReactSelectStyles(
  hasValue: boolean,
  variant: 'default' | 'filter' = 'default',
  size: 'default' | 'sm' = 'default',
): StylesConfig<StringOption, false> {
  const isFilter = variant === 'filter';
  const isSm = size === 'sm';
  const controlHeight = isSm ? 28 : 36;
  const valueHeight = isSm ? 26 : 34;
  const fontSize = isSm ? '0.75rem' : '0.875rem';
  const hPad = isSm ? 8 : isFilter ? 12 : 8;

  return {
    container: (base) => ({
      ...base,
      width: '100%',
      ...(isFilter ? { maxWidth: '100%', minWidth: 0 } : {}),
    }),
    control: (base, state) => ({
      ...base,
      minHeight: controlHeight,
      height: controlHeight,
      ...(isFilter ? { minWidth: 0, width: '100%' } : {}),
      borderRadius: 'calc(var(--radius) - 2px)',
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: state.isFocused
        ? isFilter
          ? 'hsl(var(--primary) / 0.4)'
          : 'hsl(var(--primary) / 0.5)'
        : isFilter
          ? 'hsl(var(--input))'
          : hasValue
            ? 'hsl(var(--primary) / 0.25)'
            : 'hsl(var(--input))',
      backgroundColor: state.isFocused
        ? isFilter
          ? 'hsl(var(--primary) / 0.04)'
          : 'hsl(var(--primary) / 0.03)'
        : 'hsl(var(--background))',
      boxShadow: isFilter ? 'none' : state.isFocused ? '0 0 0 2px hsl(var(--primary) / 0.15)' : 'none',
      cursor: state.isDisabled ? 'not-allowed' : 'default',
      opacity: state.isDisabled ? 0.5 : 1,
      transition: 'border-color 150ms, box-shadow 150ms, background-color 150ms',
      '&:hover': {
        borderColor: state.isFocused
          ? isFilter
            ? 'hsl(var(--primary) / 0.4)'
            : 'hsl(var(--primary) / 0.5)'
          : isFilter
            ? 'hsl(var(--input))'
            : hasValue
              ? 'hsl(var(--primary) / 0.4)'
              : 'hsl(var(--muted-foreground) / 0.35)',
      },
    }),
    valueContainer: (base) => ({
      ...base,
      height: valueHeight,
      padding: isFilter ? `0 0 0 ${hPad}px` : `0 ${isSm ? 6 : 8}px`,
      ...(isFilter ? { minWidth: 0, flexWrap: 'nowrap' as const } : {}),
    }),
    input: (base) => ({
      ...base,
      margin: 0,
      padding: 0,
      color: 'hsl(var(--foreground))',
    }),
    placeholder: (base) => ({
      ...base,
      color: 'hsl(var(--muted-foreground) / 0.8)',
      fontSize,
    }),
    singleValue: (base) => ({
      ...base,
      color: 'hsl(var(--foreground))',
      fontSize,
      ...(isFilter
        ? {
            maxWidth: '100%',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }
        : {}),
    }),
    indicatorSeparator: () => ({ display: 'none' }),
    dropdownIndicator: (base) => ({
      ...base,
      padding: isFilter ? `0 ${hPad}px 0 4px` : isSm ? '0 6px 0 2px' : '0 8px 0 4px',
      color: 'hsl(var(--muted-foreground))',
    }),
    clearIndicator: (base) => ({
      ...base,
      padding: '0 2px',
      color: 'hsl(var(--muted-foreground))',
    }),
    menuPortal: (base) => ({ ...base, zIndex: 10050 }),
    menu: (base) => ({
      ...base,
      zIndex: 10050,
      borderRadius: 'calc(var(--radius) - 2px)',
      border: '1px solid hsl(var(--border))',
      backgroundColor: 'hsl(var(--popover))',
      boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
      overflow: 'hidden',
      ...(isFilter ? { maxWidth: 288 } : {}),
    }),
    menuList: (base) => ({
      ...base,
      maxHeight: 256,
      padding: 4,
    }),
    option: (base, state) => ({
      ...base,
      fontSize,
      borderRadius: 'calc(var(--radius) - 4px)',
      padding: isFilter ? '8px 10px' : '6px 8px',
      cursor: 'pointer',
      ...(isFilter
        ? {
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }
        : {}),
      backgroundColor: state.isFocused ? 'hsl(var(--primary) / 0.06)' : 'transparent',
      color: state.isFocused
        ? 'hsl(var(--foreground))'
        : state.isSelected
          ? isFilter
            ? 'hsl(var(--foreground))'
            : 'hsl(var(--primary))'
          : 'hsl(var(--popover-foreground))',
      fontWeight: 400,
      ':active': {
        backgroundColor: 'hsl(var(--primary) / 0.12)',
      },
    }),
    noOptionsMessage: (base) => ({
      ...base,
      fontSize: '0.75rem',
      color: 'hsl(var(--muted-foreground))',
      padding: '16px 12px',
      textAlign: 'center',
    }),
  };
}

export const reactSelectMenuProps = {
  menuPortalTarget: typeof document !== 'undefined' ? document.body : null,
  menuPosition: 'fixed' as const,
  menuPlacement: 'auto' as const,
};
