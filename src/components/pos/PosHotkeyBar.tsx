import { Info } from 'lucide-react';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

type ShortcutRow = { keys: string; label: string };

function HelpSection({ title, items }: { title: string; items: ShortcutRow[] }) {
  if (!items.length) return null;
  return (
    <div className="space-y-1">
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{title}</p>
      <div className="rounded-md border divide-y">
        {items.map((item) => (
          <div
            key={`${item.keys}-${item.label}`}
            className="flex items-center justify-between gap-4 px-2.5 py-2 text-sm"
          >
            <span className="text-foreground/90">{item.label}</span>
            <kbd className="shrink-0 rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold text-foreground">
              {item.keys}
            </kbd>
          </div>
        ))}
      </div>
    </div>
  );
}

type Props = {
  pharmacyUx?: boolean;
  canViewProfit?: boolean;
  enableQuotations?: boolean;
  editingQuote?: boolean;
  sellingQuote?: boolean;
};

/** POS footer: daily keys visible + info popover for the rest. */
export function PosHotkeyBar({
  pharmacyUx,
  canViewProfit,
  enableQuotations,
  editingQuote,
  sellingQuote,
}: Props) {
  const hideQuoteHotkey = editingQuote || sellingQuote;
  const billItems: ShortcutRow[] = [
    { keys: '+ / −', label: 'Qty step · Disc% ±0.1' },
    { keys: '↑↓', label: 'Select medicine in lookup' },
    { keys: 'Enter', label: 'Add item / Qty done → search' },
    { keys: 'Tab / ←→', label: 'Qty → Disc%' },
    { keys: '↓ (empty search)', label: 'Jump to cart Qty' },
    { keys: 'Esc / F2', label: 'Back to search' },
    { keys: 'F3', label: 'New customer' },
    ...(enableQuotations && !hideQuoteHotkey ? [{ keys: 'F4', label: 'Save cart as quotation' }] : []),
    { keys: 'F5', label: 'Hold bill' },
    { keys: 'F6', label: 'Recall held bill' },
    { keys: 'F7', label: 'Customer picker' },
    { keys: 'F8', label: 'Clear bill' },
    { keys: 'F9', label: 'Save bill (no print)' },
    { keys: 'F10', label: 'Print & save bill' },
    { keys: 'F11', label: 'Reprint last bill' },
    { keys: 'Ctrl+D', label: 'Duplicate last bill' },
    { keys: 'Del', label: 'Remove selected line' },
  ];

  const pharmacyItems: ShortcutRow[] = pharmacyUx
    ? [
        { keys: 'Ctrl+G', label: 'Generic-only search toggle' },
        { keys: 'Ctrl+Shift+D', label: 'Duplicate selected line' },
      ]
    : [];

  const managerItems: ShortcutRow[] = canViewProfit
    ? [{ keys: 'Shift+V', label: 'Invoice margin (peek)' }]
    : [];

  return (
    <HotkeyBar
      actions={
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-5 shrink-0 gap-0.5 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400 hover:bg-slate-800 hover:text-amber-300"
              title="All keyboard shortcuts (cheatsheet)"
              aria-label="Keyboard shortcuts help"
            >
              <Info className="!size-3" />
              Keys
            </Button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="end"
            sideOffset={10}
            className="w-[min(100vw-1.5rem,340px)] max-h-[min(70vh,420px)] overflow-y-auto p-3 space-y-3"
          >
            <div>
              <p className="text-sm font-semibold">Keyboard shortcuts</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Daily keys are on the bar. Full list:
              </p>
            </div>
            <HelpSection title="Bill & customer" items={billItems} />
            {pharmacyItems.length > 0 && <HelpSection title="Pharmacy" items={pharmacyItems} />}
            {managerItems.length > 0 && <HelpSection title="Manager" items={managerItems} />}
          </PopoverContent>
        </Popover>
      }
    >
      <Hotkey keys="+/−" label="Qty" />
      <Hotkey keys="↑↓" label="Pick" />
      <Hotkey keys="Enter" label="Add / Next" />
      <Hotkey keys="F2" label="Search" />
      {enableQuotations && !hideQuoteHotkey ? <Hotkey keys="F4" label="Quote" /> : null}
      <Hotkey keys="F5" label="Hold" />
      <Hotkey keys="F8" label="Clear" />
      <Hotkey keys="F9" label={editingQuote ? 'Update' : 'Save'} />
      {!editingQuote ? <Hotkey keys="F10" label="Print" /> : null}
    </HotkeyBar>
  );
}
