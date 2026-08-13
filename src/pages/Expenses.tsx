import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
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
import { Save, Trash2, Loader2, Receipt, Eye, Download, Pencil, RefreshCw, ChevronLeft, ChevronRight } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { SectionPanel } from '@/components/SectionPanel';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { assertRecordDateOpen } from '@/lib/assertRecordDateOpen';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { ListLoadingOverlay, ListEmptyRow } from '@/components/list';
import { renderJsreportHtml, simpleA4ToJsreport } from '@/lib/reportJsreport';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import {
  formatReportPeriod,
  reportAppliedFiltersLine,
  reportShopChrome,
} from '@/lib/reportColumns';
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import type { Expense } from '@/types/pos';

const PAGE_SIZE = 50;

const CATEGORIES = [
  { value: 'rent', label: 'Rent' },
  { value: 'utilities', label: 'Utilities' },
  { value: 'salary', label: 'Salary' },
  { value: 'transport', label: 'Transport' },
  { value: 'misc', label: 'Misc' },
  { value: 'other', label: 'Other' },
] as const;

const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'bank', label: 'Bank' },
] as const;

type ExpenseTotals = {
  count: number;
  total: number;
  cashTotal: number;
  cardTotal: number;
  bankTotal: number;
  byCategory: { category: string; amount: number }[];
};

type ExpenseListResponse = {
  from: string | null;
  to: string | null;
  rows: Expense[];
  total?: number;
  totals: ExpenseTotals;
};

function categoryLabel(value: string) {
  return CATEGORIES.find((c) => c.value === value)?.label || value;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export default function Expenses() {
  const { can, isAdmin } = usePermissions();
  const { formatMoney, formatDate, todayKey, monthStartKey, shopType } = useShopLocale();
  const { dayClosed, enableDayClose } = useDayClosedStatus();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();

  const [rows, setRows] = useState<Expense[]>([]);
  const [totals, setTotals] = useState<ExpenseTotals | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);

  const [from, setFrom] = useState(() => monthStartKey());
  const [to, setTo] = useState(() => todayKey());
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterMethod, setFilterMethod] = useState('all');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [category, setCategory] = useState('misc');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [expenseDate, setExpenseDate] = useState(() => todayKey());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);

  const resetForm = useCallback(() => {
    setEditingId(null);
    setCategory('misc');
    setDescription('');
    setAmount('');
    setMethod('cash');
    setExpenseDate(todayKey());
    setNotes('');
  }, [todayKey]);

  // Guards against a stale (superseded) request overwriting fresher data when the
  // user changes filters again before the first response arrives.
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    try {
      const res = (await api.getExpensesPage({
        from: from || undefined,
        to: to || undefined,
        category: filterCategory !== 'all' ? filterCategory : undefined,
        method: filterMethod !== 'all' ? filterMethod : undefined,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      })) as ExpenseListResponse;
      if (requestIdRef.current !== requestId) return;
      setRows((res.rows || []) as Expense[]);
      setTotal(Number(res.total) || (res.rows?.length ?? 0));
      setTotals((res.totals as ExpenseTotals) || null);
    } catch (error: unknown) {
      if (requestIdRef.current === requestId) {
        toast({
          title: 'Failed to load expenses',
          description: getErrorMessage(error),
          variant: 'destructive',
        });
      }
    } finally {
      if (requestIdRef.current === requestId) setLoading(false);
    }
  }, [from, to, filterCategory, filterMethod, page, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);

  const startEdit = (r: Expense) => {
    setEditingId(r.id);
    setCategory(r.category || 'misc');
    setDescription(r.description || '');
    setAmount(String(r.amount ?? ''));
    setMethod(r.method || 'cash');
    setExpenseDate(r.expenseDate || todayKey());
    setNotes(r.notes || '');
  };

  const handleSave = useCallback(async () => {
    if (!can('expenses.create')) return;
    const amt = round2(parseFloat(amount));
    if (!(amt > 0)) {
      toast({ title: 'Enter a valid amount', variant: 'destructive' });
      return;
    }
    const ok = await assertRecordDateOpen(expenseDate, isAdmin, toast, {
      enableDayClose,
      actionLabel: editingId ? 'Editing' : 'Saving',
    });
    if (!ok) return;
    setSaving(true);
    try {
      const payload = {
        category,
        description: description.trim(),
        amount: amt,
        method,
        expenseDate,
        notes: notes.trim() || undefined,
      };
      if (editingId) {
        await api.updateExpense(editingId, payload);
        toast({ title: 'Expense updated' });
      } else {
        await api.createExpense(payload);
        toast({ title: 'Expense saved' });
      }
      resetForm();
      await load();
    } catch (error: unknown) {
      toast({
        title: editingId ? 'Update failed' : 'Save failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  }, [
    can,
    amount,
    isAdmin,
    enableDayClose,
    expenseDate,
    editingId,
    category,
    description,
    method,
    notes,
    toast,
    resetForm,
    load,
  ]);

  const handleDelete = async () => {
    if (!deleteTarget || !can('expenses.delete')) return;
    const ok = await assertRecordDateOpen(deleteTarget.expenseDate, isAdmin, toast, {
      enableDayClose,
      actionLabel: 'Deleting',
    });
    if (!ok) return;
    try {
      await api.deleteExpense(deleteTarget.id);
      toast({ title: 'Expense deleted' });
      if (editingId === deleteTarget.id) resetForm();
      await load();
    } catch (error: unknown) {
      toast({
        title: 'Delete failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setDeleteTarget(null);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (deleteTarget || previewOpen) return;
      if (e.key === 'F9') {
        e.preventDefault();
        if (!saving) void handleSave();
      }
      if (e.key === 'Escape' && editingId) {
        e.preventDefault();
        resetForm();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteTarget, previewOpen, saving, handleSave, editingId, resetForm]);

  const periodLabel = useMemo(
    () => `${from || '…'} → ${to || '…'}`,
    [from, to]
  );

  const handlePreview = async () => {
    setPreviewOpen(true);
    setPreviewHtml('');
    setPreviewLoading(true);
    try {
      const all = (await api.getExpenses({
        from: from || undefined,
        to: to || undefined,
        category: filterCategory !== 'all' ? filterCategory : undefined,
        method: filterMethod !== 'all' ? filterMethod : undefined,
      })) as ExpenseListResponse | Expense[];
      const printRows = Array.isArray(all) ? all : all.rows || [];
      const printTotals = Array.isArray(all) ? totals : all.totals || totals;
      const entryCount = printTotals?.count ?? printRows.length;
      const totalAmt =
        printTotals?.total ?? printRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
      const html = await renderJsreportHtml(
        simpleA4ToJsreport({
        title: 'Expense Register',
        ...reportShopChrome(settings, shopType, logoUrl),
        period: formatReportPeriod(from, to),
        filters: reportAppliedFiltersLine([
          { label: 'Category', on: filterCategory !== 'all' },
          { label: 'Method', on: filterMethod !== 'all' },
        ]),
        kpis: [
          { label: 'Entries', value: String(entryCount) },
          { label: 'Total', value: formatMoney(totalAmt) },
          { label: 'Cash', value: formatMoney(printTotals?.cashTotal ?? 0) },
          ...(Number(printTotals?.cardTotal) > 0
            ? [{ label: 'Card', value: formatMoney(printTotals.cardTotal) }]
            : []),
          ...(Number(printTotals?.bankTotal) > 0
            ? [{ label: 'Bank', value: formatMoney(printTotals.bankTotal) }]
            : []),
        ],
        columns: [
          { key: 'expenseNumber', label: '#' },
          { key: 'expenseDate', label: 'Date' },
          { key: 'category', label: 'Category' },
          { key: 'description', label: 'Description' },
          { key: 'amount', label: 'Amount', align: 'right' },
          { key: 'method', label: 'Method' },
          { key: 'notes', label: 'Notes' },
        ],
        rows: printRows.map((r) => ({
          expenseNumber: r.expenseNumber,
          expenseDate: formatDate(r.expenseDate, 'date'),
          category: categoryLabel(r.category),
          description: r.description || '—',
          amount: formatMoney(r.amount),
          method: r.method || 'cash',
          notes: r.notes || '—',
        })),
        totalsRow: {
          expenseNumber: 'Total',
          expenseDate: '',
          category: '',
          description: '',
          amount: formatMoney(totalAmt),
          method: '',
          notes: '',
        },
        sections: printTotals?.byCategory?.length
          ? [
              {
                title: 'By category',
                columns: [
                  { key: 'category', label: 'Category' },
                  { key: 'amount', label: 'Amount', align: 'right' as const },
                ],
                rows: printTotals.byCategory.map((c) => ({
                  category: categoryLabel(c.category),
                  amount: formatMoney(c.amount),
                })),
                totalsRow: {
                  category: 'Total',
                  amount: formatMoney(
                    printTotals.byCategory.reduce((s, c) => s + (Number(c.amount) || 0), 0)
                  ),
                },
              },
            ]
          : undefined,
      })
      );
      setPreviewHtml(html);
    } catch (err) {
      setPreviewOpen(false);
      toast({
        title: 'Preview failed',
        description: getErrorMessage(err),
        variant: 'destructive',
      });
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleCsv = () => {
    if (!rows.length) return;
    const n = downloadCsv(
      `expenses-${from || 'all'}_to_${to || 'all'}-${todayCsvStamp()}.csv`,
      [
        { key: 'expenseNumber', label: 'Expense #' },
        { key: 'expenseDate', label: 'Date' },
        { key: 'category', label: 'Category' },
        { key: 'description', label: 'Description' },
        { key: 'amount', label: 'Amount' },
        { key: 'method', label: 'Method' },
        { key: 'notes', label: 'Notes' },
      ],
      rows.map((r) => ({
        expenseNumber: r.expenseNumber,
        expenseDate: formatDate(r.expenseDate, 'date'),
        category: r.category,
        description: r.description || '',
        amount: r.amount,
        method: r.method || 'cash',
        notes: r.notes || '',
      }))
    );
    toast({ title: 'CSV exported', description: `${n} expense(s)` });
  };

  const canSave = can('expenses.create');

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Expenses"
        icon={Receipt}
        subtitle="Expense register (cash out) · Day-close aware"
        actions={
          <>
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void load()}>
              <RefreshCw className="h-3.5 w-3.5 mr-1" />
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={!rows.length}
              onClick={handlePreview}
            >
              <Eye className="h-3.5 w-3.5 mr-1" />
              Preview
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={!rows.length}
              onClick={handleCsv}
            >
              <Download className="h-3.5 w-3.5 mr-1" />
              Export CSV
            </Button>
            {canSave ? (
              <Button
                type="button"
                size="sm"
                className="h-8 font-bold"
                disabled={saving}
                onClick={() => void handleSave()}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5 mr-1" />
                )}
                {editingId ? 'Update Expense' : 'Save Expense'}
              </Button>
            ) : undefined}
          </>
        }
      />

      <div className="shrink-0 flex flex-wrap gap-2 items-end rounded-md border bg-card p-2.5">
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">From</Label>
          <Input
            type="date"
            value={from}
            onChange={(e) => {
              setPage(0);
              setFrom(e.target.value);
            }}
            className="h-9 w-[150px]"
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">To</Label>
          <Input
            type="date"
            value={to}
            onChange={(e) => {
              setPage(0);
              setTo(e.target.value);
            }}
            className="h-9 w-[150px]"
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">Category</Label>
          <Select
            value={filterCategory}
            onValueChange={(v) => {
              setPage(0);
              setFilterCategory(v);
            }}
          >
            <SelectTrigger className="h-9 w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              {CATEGORIES.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">Method</Label>
          <Select
            value={filterMethod}
            onValueChange={(v) => {
              setPage(0);
              setFilterMethod(v);
            }}
          >
            <SelectTrigger className="h-9 w-[120px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              {METHODS.map((m) => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {totals && (
          <div className="flex flex-wrap gap-1.5 ml-auto">
            <Badge variant="secondary" className="h-7 tabular-nums">
              {totals.count} · {formatMoney(totals.total)}
            </Badge>
            <Badge variant="outline" className="h-7 tabular-nums">
              Cash {formatMoney(totals.cashTotal)}
            </Badge>
            <Badge variant="outline" className="h-7 tabular-nums hidden sm:inline-flex">
              Card {formatMoney(totals.cardTotal)}
            </Badge>
            <Badge variant="outline" className="h-7 tabular-nums hidden sm:inline-flex">
              Bank {formatMoney(totals.bankTotal)}
            </Badge>
          </div>
        )}
      </div>

      <SectionPanel
        tone="expense"
        title={editingId ? 'Edit Expense' : 'New Expense'}
        icon={Receipt}
        bodyClassName="p-3 grid grid-cols-2 md:grid-cols-6 gap-2.5"
      >
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">Category</Label>
          <Select value={category} onValueChange={setCategory} disabled={!canSave}>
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
            disabled={!canSave}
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
            disabled={!canSave}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">Method</Label>
          <Select value={method} onValueChange={setMethod} disabled={!canSave}>
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {METHODS.map((m) => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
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
            disabled={!canSave}
          />
        </div>
        <div className="flex flex-col gap-1 col-span-2 md:col-span-3">
          <Label className="text-xs font-semibold">Notes</Label>
          <Input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="h-9"
            placeholder="Optional note…"
            disabled={!canSave}
          />
        </div>
        {editingId && (
          <div className="col-span-2 md:col-span-3 flex items-end gap-2">
            <Button type="button" size="sm" variant="outline" className="h-9" onClick={resetForm}>
              Cancel edit
            </Button>
            <span className="text-xs text-muted-foreground">Editing {editingId.slice(0, 8)}…</span>
          </div>
        )}
      </SectionPanel>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase text-muted-foreground">
            Expense Register
            {totals ? ` · ${periodLabel}` : ''}
          </span>
          <span className="text-xs text-muted-foreground">
            {total === 0 ? (
              '0'
            ) : (
              <>
                {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of{' '}
                <b className="text-foreground">{total}</b>
              </>
            )}
          </span>
        </div>
        <div className="app-h-scroll relative min-h-0 flex-1">
          {loading && <ListLoadingOverlay />}
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-8 text-xs">#</TableHead>
                <TableHead className="h-8 text-xs">Date</TableHead>
                <TableHead className="h-8 text-xs">Category</TableHead>
                <TableHead className="h-8 text-xs">Description</TableHead>
                <TableHead className="h-8 text-xs text-right">Amount</TableHead>
                <TableHead className="h-8 text-xs hidden sm:table-cell">Method</TableHead>
                <TableHead className="h-8 text-xs hidden md:table-cell">Notes</TableHead>
                <TableHead className="h-8 w-16" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && !loading ? (
                <ListEmptyRow colSpan={8} message="No expenses in this range." />
              ) : (
                rows.map((r) => (
                  <TableRow
                    key={r.id}
                    className={`text-sm ${editingId === r.id ? 'bg-muted/40' : ''}`}
                  >
                    <TableCell className="py-1.5 font-mono text-xs">{r.expenseNumber}</TableCell>
                    <TableCell className="py-1.5 text-xs tabular-nums">
                      {formatDate(r.expenseDate, 'date')}
                    </TableCell>
                    <TableCell className="py-1.5 text-xs">{categoryLabel(r.category)}</TableCell>
                    <TableCell className="py-1.5">{r.description || '—'}</TableCell>
                    <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                      {formatMoney(r.amount)}
                    </TableCell>
                    <TableCell className="py-1.5 capitalize text-xs hidden sm:table-cell">
                      {r.method}
                    </TableCell>
                    <TableCell className="py-1.5 text-xs text-muted-foreground hidden md:table-cell max-w-[160px] truncate">
                      {r.notes || '—'}
                    </TableCell>
                    <TableCell className="py-1.5">
                      <div className="flex gap-0.5">
                        {canSave && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={() => startEdit(r)}
                            aria-label="Edit"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {can('expenses.delete') && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-destructive"
                            onClick={() => setDeleteTarget(r)}
                            aria-label="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        {total > 0 && (
          <div className="shrink-0 flex items-center justify-between gap-2 border-t bg-muted/40 px-2 py-1">
            <span className="text-xs text-muted-foreground">
              Page {page + 1} of {totalPages}
            </span>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7"
                disabled={loading || page <= 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" />
                Prev
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7"
                disabled={loading || page >= totalPages - 1}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <HotkeyBar hint="Expense register · cash out only (full drawer on Day Close)">
        <Hotkey keys="F9" label={editingId ? 'Update' : 'Save'} />
        {editingId ? <Hotkey keys="Esc" label="Cancel edit" /> : null}
      </HotkeyBar>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete expense?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{deleteTarget?.expenseNumber}</strong> (
              {deleteTarget ? formatMoney(deleteTarget.amount) : ''})?
              {dayClosed && deleteTarget?.expenseDate === todayKey()
                ? ' This day is closed — Day Close cash totals may drift.'
                : ''}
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

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title="Expense Register"
        html={previewLoading ? '' : previewHtml}
      />
    </PageShell>
  );
}
