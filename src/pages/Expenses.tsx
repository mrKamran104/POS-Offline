import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Save, Trash2, Loader2, Receipt } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import type { Expense } from '@/types/pos';

const CATEGORIES = [
  { value: 'rent', label: 'Rent' },
  { value: 'utilities', label: 'Utilities' },
  { value: 'salary', label: 'Salary' },
  { value: 'transport', label: 'Transport' },
  { value: 'misc', label: 'Misc' },
  { value: 'other', label: 'Other' },
] as const;

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

export default function Expenses() {
  const { can } = usePermissions();
  const { formatMoney } = useShopLocale();
  const { toast } = useToast();

  const [rows, setRows] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState('misc');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [expenseDate, setExpenseDate] = useState(todayKey);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await api.getExpenses());
    } catch (error: unknown) {
      toast({
        title: 'Failed to load expenses',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async () => {
    if (!can('expenses.create')) return;
    const amt = parseFloat(amount);
    if (!(amt > 0)) {
      toast({ title: 'Enter a valid amount', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      await api.createExpense({
        category,
        description: description.trim(),
        amount: amt,
        method,
        expenseDate,
      });
      toast({ title: 'Expense saved' });
      setDescription('');
      setAmount('');
      setCategory('misc');
      setMethod('cash');
      setExpenseDate(todayKey());
      await load();
    } catch (error: unknown) {
      toast({
        title: 'Save failed',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !can('expenses.delete')) return;
    try {
      await api.deleteExpense(deleteTarget.id);
      toast({ title: 'Expense deleted' });
      await load();
    } catch (error: unknown) {
      toast({
        title: 'Delete failed',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setDeleteTarget(null);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (deleteTarget) return;
      if (e.key === 'F9') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleteTarget, saving]);

  return (
    <PageShell className="flex flex-col gap-2 !p-2 md:!p-3 !pb-0 min-h-0">
      <div className="flex flex-col gap-2 border-b pb-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg md:text-xl font-bold leading-tight">Cash Book / Expenses</h1>
          <p className="text-[11px] text-muted-foreground">Shop expenses · Day-close aware</p>
        </div>
        {can('expenses.create') && (
          <Button
            type="button"
            size="sm"
            className="h-8 font-bold"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1" />}
            Save Expense
          </Button>
        )}
      </div>

      <div className="rounded-md border bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-semibold uppercase text-muted-foreground flex items-center gap-2">
          <Receipt className="h-3.5 w-3.5" />
          New Expense
        </div>
        <div className="p-3 grid grid-cols-2 md:grid-cols-5 gap-2.5">
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Category</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIES.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1 col-span-2">
            <Label className="text-xs font-semibold">Description</Label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="h-9"
              placeholder="What was paid…"
              disabled={!can('expenses.create')}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Amount</Label>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="h-9"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Method</Label>
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">Cash</SelectItem>
                <SelectItem value="card">Card</SelectItem>
                <SelectItem value="bank">Bank</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Date</Label>
            <Input
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              className="h-9"
            />
          </div>
        </div>
      </div>

      <div className="flex min-h-[200px] flex-1 flex-col rounded-md border overflow-hidden bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
          Expense Register · {rows.length}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {loading ? (
            <div className="flex h-24 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">#</TableHead>
                  <TableHead className="h-8 text-xs">Date</TableHead>
                  <TableHead className="h-8 text-xs">Category</TableHead>
                  <TableHead className="h-8 text-xs">Description</TableHead>
                  <TableHead className="h-8 text-xs text-right">Amount</TableHead>
                  <TableHead className="h-8 text-xs hidden sm:table-cell">Method</TableHead>
                  <TableHead className="h-8 w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-20 text-center text-sm text-muted-foreground">
                      No expenses yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((r) => (
                    <TableRow key={r.id} className="text-sm">
                      <TableCell className="py-1.5 font-mono text-xs">{r.expenseNumber}</TableCell>
                      <TableCell className="py-1.5 text-xs tabular-nums">{r.expenseDate}</TableCell>
                      <TableCell className="py-1.5 capitalize text-xs">{r.category}</TableCell>
                      <TableCell className="py-1.5">{r.description || '—'}</TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatMoney(r.amount)}
                      </TableCell>
                      <TableCell className="py-1.5 capitalize text-xs hidden sm:table-cell">{r.method}</TableCell>
                      <TableCell className="py-1.5">
                        {can('expenses.delete') && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-destructive"
                            onClick={() => setDeleteTarget(r)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </div>
      </div>

      <HotkeyBar hint="Cash Book / Expenses">
        <Hotkey keys="F9" label="Save Expense" />
      </HotkeyBar>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete expense?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{deleteTarget?.expenseNumber}</strong> (
              {deleteTarget ? formatMoney(deleteTarget.amount) : ''})?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDelete()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}
