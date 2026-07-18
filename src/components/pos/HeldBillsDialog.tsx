import { useState } from 'react';
import {
  Dialog,
  DialogContent,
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
import type { HeldBill } from '@/lib/posHeldBills';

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
      <DialogContent className="max-w-lg p-0 overflow-hidden gap-0">
        <DialogHeader className="border-b border-primary/15 bg-primary/[0.06] px-4 py-2.5">
          <DialogTitle>Held / Parked Bills</DialogTitle>
        </DialogHeader>
        <div className="max-h-[50vh] overflow-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40">
                <TableHead className="h-8 text-xs">Time</TableHead>
                <TableHead className="h-8 text-xs">Label / Customer</TableHead>
                <TableHead className="h-8 text-xs text-right">Items</TableHead>
                <TableHead className="h-8 text-xs text-right">Total</TableHead>
                <TableHead className="h-8 w-[160px]" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {bills.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-20 text-center text-sm text-muted-foreground">
                    No held bills
                  </TableCell>
                </TableRow>
              ) : (
                bills.map((bill) => (
                  <TableRow key={bill.id}>
                    <TableCell className="py-2 text-xs">
                      {new Date(bill.heldAt).toLocaleString(undefined, {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </TableCell>
                    <TableCell className="py-2 text-sm">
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
                          className="h-7 text-sm"
                          autoFocus
                          placeholder="Hold label"
                          disabled={renaming}
                        />
                      ) : (
                        <button
                          type="button"
                          className="text-left w-full"
                          onClick={() => startRename(bill)}
                          title="Click to rename"
                        >
                          <div className="font-medium leading-tight">
                            {bill.label || bill.customerName}
                          </div>
                          {bill.label && (
                            <div className="text-[10px] text-muted-foreground">{bill.customerName}</div>
                          )}
                          <Badge variant="outline" className="mt-0.5 text-[10px] px-1 py-0 h-4 capitalize">
                            {bill.priceMode}
                          </Badge>
                        </button>
                      )}
                    </TableCell>
                    <TableCell className="py-2 text-right text-sm">{bill.items.length}</TableCell>
                    <TableCell className="py-2 text-right text-sm font-semibold tabular-nums">
                      {formatMoney(bill.subtotal - bill.discount)}
                    </TableCell>
                    <TableCell className="py-2">
                      <div className="flex gap-1 justify-end">
                        <Button size="sm" className="h-7 text-xs" onClick={() => onRecall(bill)}>
                          Recall
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => onDelete(bill.id)}
                        >
                          Del
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        <DialogFooter className="px-4 py-2.5">
          <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
