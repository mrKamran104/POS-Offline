import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { HeldBill } from '@/lib/posHeldBills';

function formatHeldTime(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
  const time = d.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${date} ${time}`;
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bills: HeldBill[];
  formatMoney: (n: number) => string;
  onRecall: (bill: HeldBill) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, label: string) => void | Promise<void>;
};

export function HeldBillsDialog({
  open,
  onOpenChange,
  bills,
  formatMoney,
  onRecall,
  onDelete,
  onRename,
}: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [renaming, setRenaming] = useState(false);

  const startRename = (bill: HeldBill) => {
    setEditingId(bill.id);
    setEditLabel(bill.label || '');
  };

  const commitRename = async (id: string) => {
    if (renaming) return;
    setRenaming(true);
    try {
      await onRename(id, editLabel);
      setEditingId(null);
      setEditLabel('');
    } finally {
      setRenaming(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="z-[60] w-[min(720px,96vw)] max-w-[720px] gap-0 overflow-hidden p-0 sm:rounded-md">
        <DialogHeader className="space-y-1 border-b border-border bg-muted/40 px-4 py-3 pr-10">
          <DialogTitle className="text-base">Held / Parked Bills</DialogTitle>
          <DialogDescription>
            {bills.length
              ? `${bills.length} bill(s) parked — recall to continue or delete to discard.`
              : 'No bills on hold. Use F5 on POS to park the current sale.'}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[min(calc(100vh-11rem),480px)] overflow-y-auto overflow-x-auto">
          {bills.length === 0 ? (
            <p className="px-4 py-12 text-center text-sm text-muted-foreground">No held bills</p>
          ) : (
            <div className="overflow-x-auto">
              <Table className="min-w-[620px]">
                <TableHeader>
                  <TableRow className="bg-muted/30 hover:bg-muted/30">
                    <TableHead className="h-9 w-[122px] shrink-0 text-xs">Time</TableHead>
                    <TableHead className="h-9 min-w-[160px] text-xs">Label / Customer</TableHead>
                    <TableHead className="h-9 w-16 text-xs text-center">Items</TableHead>
                    <TableHead className="h-9 w-28 text-xs text-center">Total</TableHead>
                    <TableHead className="h-9 w-[108px] text-xs text-center">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bills.map((bill) => (
                    <TableRow key={bill.id}>
                      <TableCell className="w-[122px] shrink-0 py-2.5 align-middle text-xs tabular-nums text-muted-foreground whitespace-nowrap">
                        {formatHeldTime(bill.heldAt)}
                      </TableCell>
                      <TableCell className="py-2.5 align-middle">
                        {editingId === bill.id ? (
                          <Input
                            value={editLabel}
                            onChange={(e) => setEditLabel(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void commitRename(bill.id);
                              }
                              if (e.key === 'Escape') {
                                setEditingId(null);
                              }
                            }}
                            onBlur={() => void commitRename(bill.id)}
                            className="h-8 text-sm"
                            autoFocus
                            placeholder="Hold label"
                            disabled={renaming}
                          />
                        ) : (
                          <button
                            type="button"
                            className="w-full text-left rounded-sm hover:bg-muted/50 px-1 -mx-1 py-0.5"
                            onClick={() => startRename(bill)}
                            title="Click to rename label"
                          >
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              {bill.label ? (
                                <>
                                  <span className="font-medium text-sm leading-tight">{bill.label}</span>
                                  <span className="text-muted-foreground text-xs">·</span>
                                </>
                              ) : null}
                              <span
                                className={cn(
                                  'text-sm leading-tight',
                                  bill.label ? 'text-muted-foreground' : 'font-medium'
                                )}
                              >
                                {bill.customerName}
                              </span>
                              <Badge
                                variant="outline"
                                className="text-[10px] px-1.5 py-0 h-4 capitalize font-normal shrink-0"
                              >
                                {bill.priceMode}
                              </Badge>
                            </div>
                          </button>
                        )}
                      </TableCell>
                      <TableCell className="w-16 py-2.5 align-middle text-center text-sm tabular-nums">
                        {bill.items.length}
                      </TableCell>
                      <TableCell className="w-28 py-2.5 align-middle text-center text-sm font-semibold tabular-nums">
                        {formatMoney(bill.subtotal - bill.discount)}
                      </TableCell>
                      <TableCell className="py-2.5 align-middle">
                        <div className="flex items-center justify-center gap-1">
                          <Button
                            size="sm"
                            className="h-8 text-xs px-2.5"
                            onClick={() => onRecall(bill)}
                          >
                            Recall
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            className="h-8 w-8 shrink-0 text-destructive hover:text-destructive"
                            onClick={() => onDelete(bill.id)}
                            title="Delete held bill"
                            aria-label="Delete held bill"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-border bg-muted/20 px-4 py-3 sm:justify-between">
          <span className="text-xs text-muted-foreground hidden sm:inline">
            F6 · Recall from toolbar
          </span>
          <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
