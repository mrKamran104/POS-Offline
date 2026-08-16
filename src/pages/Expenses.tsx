import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { Save, Trash2, Loader2, Receipt, Eye, Download, Pencil, RefreshCw, ChevronLeft, ChevronRight, Plus, Eraser } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { ReportPeriodSelect } from '@/components/ReportPeriodSelect';
import { useReportPeriodRange } from '@/hooks/useReportPeriodRange';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { assertRecordDateOpen } from '@/lib/assertRecordDateOpen';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { ListLoadingOverlay, ListEmptyRow, ListErrorBanner } from '@/components/list';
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
const PREVIEW_CAP = 500;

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

function methodLabel(value: string) {
  return METHODS.find((m) => m.value === value)?.label || value;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export default function Expenses() {
  const { can, isAdmin } = usePermissions();
  const { formatAmount, formatDate, todayKey, shopType } = useShopLocale();
  const { dayClosed, enableDayClose } = useDayClosedStatus();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();
  const period = useReportPeriodRange({ defaultPreset: 'month' });
  const { from, to } = period;

  const [rows, setRows] = useState<Expense[]>([]);
  const [totals, setTotals] = useState<ExpenseTotals | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [page, setPage] = useState(0);

  const [filterCategory, setFilterCategory] = useState('all');
  const [filterMethod, setFilterMethod] = useState('all');
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingNumber, setEditingNumber] = useState('');
  const [selectedExpense, setSelectedExpense] = useState<Expense | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [category, setCategory] = useState('misc');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [expenseDate, setExpenseDate] = useState(() => todayKey());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const descriptionRef = useRef<HTMLInputElement>(null);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);

  const fillForm = useCallback(
    (r?: Expense | null) => {
      setEditingId(r?.id || null);
      setEditingNumber(r?.expenseNumber || '');
      setSelectedExpense(r || null);
      setCategory(r?.category || 'misc');
      setDescription(r?.description || '');
      setAmount(r ? String(r.amount ?? '') : '');
      setMethod(r?.method || 'cash');
      setExpenseDate(r?.expenseDate || todayKey());
      setNotes(r?.notes || '');
    },
    [todayKey]
  );

  const resetForm = useCallback(() => {
    fillForm(null);
  }, [fillForm]);

  const closeFormDialog = () => {
    setFormOpen(false);
    resetForm();
  };

  const openNewExpense = () => {
    resetForm();
    setFormOpen(true);
    setTimeout(() => descriptionRef.current?.focus(), 50);
  };

  const startEdit = (r: Expense) => {
    fillForm(r);
    setFormOpen(true);
    setTimeout(() => descriptionRef.current?.focus(), 50);
  };

  const handleClear = () => {
    if (selectedExpense) fillForm(selectedExpense);
    else resetForm();
    setTimeout(() => descriptionRef.current?.focus(), 50);
  };

  const listParams = useCallback(
    (limit: number, offset: number) => ({
      from: from || undefined,
      to: to || undefined,
      category: filterCategory !== 'all' ? filterCategory : undefined,
      method: filterMethod !== 'all' ? filterMethod : undefined,
      q: q.trim() || undefined,
      limit,
      offset,
    }),
    [from, to, filterCategory, filterMethod, q]
  );

  // Guards against a stale (superseded) request overwriting fresher data when the
  // user changes filters again before the first response arrives.
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    try {
      const res = (await api.getExpensesPage(
        listParams(PAGE_SIZE, page * PAGE_SIZE)
      )) as ExpenseListResponse;
      if (requestIdRef.current !== requestId) return;
      const nextTotal = Number(res.total) || (res.rows?.length ?? 0);
      const maxPage = Math.max(0, Math.ceil(nextTotal / PAGE_SIZE) - 1);
      setListError('');
      setRows((res.rows || []) as Expense[]);
      setTotal(nextTotal);
      setTotals((res.totals as ExpenseTotals) || null);
      if (page > maxPage) setPage(maxPage);
    } catch (error: unknown) {
      if (requestIdRef.current === requestId) {
        setRows([]);
        setTotal(0);
        setTotals(null);
        setListError(getErrorMessage(error, 'Failed to load expenses'));
      }
    } finally {
      if (requestIdRef.current === requestId) setLoading(false);
    }
  }, [listParams, page]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const next = qInput.trim();
    if (next === q) return;
    const delay = next ? 250 : 0;
    const handle = window.setTimeout(() => {
      setPage(0);
      setQ(next);
    }, delay);
    return () => window.clearTimeout(handle);
  }, [qInput, q]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);

  const handleSave = useCallback(async () => {
    if (savingRef.current) return;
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
    savingRef.current = true;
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
      } else {
        await api.createExpense(payload);
      }
      const outside = Boolean(from && to && (expenseDate < from || expenseDate > to));
      toast({
        title: editingId ? 'Expense updated' : 'Expense saved',
        description: outside ? 'Period expanded to include this date.' : undefined,
      });
      closeFormDialog();
      if (outside) {
        period.setCustomStart(expenseDate < from ? expenseDate : from);
        period.setCustomEnd(expenseDate > to ? expenseDate : to);
        period.setPreset('custom');
      }
      if (page !== 0) setPage(0);
      else if (!outside) await load();
    } catch (error: unknown) {
      toast({
        title: editingId ? 'Update failed' : 'Save failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      savingRef.current = false;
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
    from,
    to,
    page,
    period.setCustomStart,
    period.setCustomEnd,
    period.setPreset,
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
      if (editingId === deleteTarget.id) closeFormDialog();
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
      if (!formOpen) return;
      if (e.key === 'F8') {
        e.preventDefault();
        handleClear();
      }
      if (e.key === 'F9') {
        e.preventDefault();
        if (!saving) void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteTarget, previewOpen, formOpen, saving, handleSave]);

  const periodLabel = formatReportPeriod(from, to);

  const applySearch = () => {
    const next = qInput.trim();
    setPage(0);
    if (next === q) void load();
    else setQ(next);
  };

  const handlePreview = async () => {
    setPreviewOpen(true);
    setPreviewHtml('');
    setPreviewLoading(true);
    try {
      const all = (await api.getExpensesPage(listParams(PREVIEW_CAP, 0))) as ExpenseListResponse;
      const printRows = all.rows || [];
      const printTotals = all.totals || totals;
      const matchCount = Number(all.total) || printRows.length;
      if (!printRows.length) {
        setPreviewOpen(false);
        toast({
          title: 'Nothing to preview',
          description: 'No expenses match the current filters.',
          variant: 'destructive',
        });
        return;
      }
      if (matchCount > printRows.length) {
        toast({
          title: 'Preview limited',
          description: `Showing first ${printRows.length} of ${matchCount} expenses. Narrow the period or filters.`,
        });
      }
      const entryCount = printTotals?.count ?? matchCount;
      const totalAmt =
        printTotals?.total ?? printRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
      const html = await renderJsreportHtml(
        simpleA4ToJsreport({
        title: 'Expense Register',
        ...reportShopChrome(settings, shopType, logoUrl),
        period: formatReportPeriod(from, to),
        filters: reportAppliedFiltersLine([
          { label: categoryLabel(filterCategory), on: filterCategory !== 'all' },
          { label: methodLabel(filterMethod), on: filterMethod !== 'all' },
          { label: `Search “${q.trim()}”`, on: q.trim() },
        ]),
        kpis: [
          {
            label: 'Entries',
            value:
              matchCount > printRows.length
                ? `${printRows.length} of ${entryCount}`
                : String(entryCount),
          },
          { label: 'Total', value: formatAmount(totalAmt) },
          { label: 'Cash', value: formatAmount(printTotals?.cashTotal ?? 0) },
          ...(Number(printTotals?.cardTotal) > 0
            ? [{ label: 'Card', value: formatAmount(printTotals.cardTotal) }]
            : []),
          ...(Number(printTotals?.bankTotal) > 0
            ? [{ label: 'Bank', value: formatAmount(printTotals.bankTotal) }]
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
          amount: formatAmount(r.amount),
          method: methodLabel(r.method || 'cash'),
          notes: r.notes || '—',
        })),
        totalsRow: {
          expenseNumber: 'Total',
          expenseDate: '',
          category: '',
          description: '',
          amount: formatAmount(totalAmt),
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
                  amount: formatAmount(c.amount),
                })),
                totalsRow: {
                  category: 'Total',
                  amount: formatAmount(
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

  const handleCsv = async () => {
    try {
      const all = (await api.getExpensesPage(listParams(PREVIEW_CAP, 0))) as ExpenseListResponse;
      const exportRows = all.rows || [];
      const matchCount = Number(all.total) || exportRows.length;
      if (!exportRows.length) {
        toast({
          title: 'Nothing to export',
          description: 'No expenses match the current filters.',
          variant: 'destructive',
        });
        return;
      }
      if (matchCount > exportRows.length) {
        toast({
          title: 'CSV limited',
          description: `Exported first ${exportRows.length} of ${matchCount} expenses. Narrow the period or filters.`,
        });
      }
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
        exportRows.map((r) => ({
          expenseNumber: r.expenseNumber,
          expenseDate: formatDate(r.expenseDate, 'date'),
          category: categoryLabel(r.category),
          description: r.description || '',
          amount: r.amount,
          method: methodLabel(r.method || 'cash'),
          notes: r.notes || '',
        }))
      );
      toast({ title: 'CSV exported', description: `${n} expense(s)` });
    } catch (error: unknown) {
      toast({
        title: 'CSV export failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    }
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
            {canSave ? (
              <Button type="button" size="sm" className="h-8 font-bold" onClick={openNewExpense}>
                <Plus className="h-3.5 w-3.5 mr-1" />
                New
              </Button>
            ) : undefined}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => {
                setPage(0);
                setQ(qInput.trim());
                if (qInput.trim() === q) void load();
              }}
            >
              <RefreshCw className="h-3.5 w-3.5 mr-1" />
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={total === 0 || previewLoading}
              onClick={() => void handlePreview()}
            >
              {previewLoading ? (
                <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
              ) : (
                <Eye className="h-3.5 w-3.5 mr-1" />
              )}
              Preview
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={total === 0}
              onClick={() => void handleCsv()}
            >
              <Download className="h-3.5 w-3.5 mr-1" />
              Export CSV
            </Button>
          </>
        }
      />

      <div className="shrink-0 rounded-md border bg-card p-2 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-1.5">
        <div className="col-span-2">
          <ReportPeriodSelect
            idPrefix="expenses"
            size="md"
            preset={period.preset}
            onPresetChange={(v) => {
              setPage(0);
              period.setPreset(v);
            }}
            customStart={period.customStart}
            customEnd={period.customEnd}
            onCustomStartChange={(v) => {
              setPage(0);
              period.setCustomStart(v);
            }}
            onCustomEndChange={(v) => {
              setPage(0);
              period.setCustomEnd(v);
            }}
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
            <SelectTrigger className="h-9">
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
            <SelectTrigger className="h-9">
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
        <div className="flex flex-col gap-1 col-span-2">
          <Label className="text-xs font-semibold">Search</Label>
          <Input
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applySearch();
            }}
            placeholder="Expense #, description, notes…"
            className="h-9"
          />
        </div>
      </div>

      <div className="shrink-0 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Entries</p>
          <p className="text-lg font-bold tabular-nums">{totals?.count ?? 0}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Total</p>
          <p className="text-lg font-bold tabular-nums">{formatAmount(totals?.total ?? 0)}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Cash</p>
          <p className="text-lg font-bold tabular-nums">{formatAmount(totals?.cashTotal ?? 0)}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Card / Bank</p>
          <p className="text-lg font-bold tabular-nums">
            {formatAmount((totals?.cardTotal ?? 0) + (totals?.bankTotal ?? 0))}
          </p>
        </div>
      </div>

      {listError ? <ListErrorBanner message={listError} onRetry={() => void load()} /> : null}

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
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
                <ListEmptyRow
                  colSpan={8}
                  message={
                    listError
                      ? 'Could not load expenses.'
                      : canSave
                        ? 'No expenses for these filters. Click New to add an expense.'
                        : 'No expenses for these filters.'
                  }
                />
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
                      {formatAmount(r.amount)}
                    </TableCell>
                    <TableCell className="py-1.5 text-xs hidden sm:table-cell">
                      {methodLabel(r.method || 'cash')}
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
        {formOpen && <Hotkey keys="F8" label="Clear" />}
        {formOpen && <Hotkey keys="F9" label={editingId ? 'Update' : 'Save'} />}
      </HotkeyBar>

      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          if (!open) closeFormDialog();
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSave();
            }}
          >
            <DialogHeader>
              <DialogTitle className="text-base">
                {editingId ? `Edit ${editingNumber || 'expense'}` : 'New expense'}
              </DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2.5 pt-2 pb-2">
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
              <div className="flex flex-col gap-1">
                <Label className="text-xs font-semibold">Amount *</Label>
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
              <div className="flex flex-col gap-1 sm:col-span-2">
                <Label className="text-xs font-semibold">Description</Label>
                <Input
                  ref={descriptionRef}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="h-9"
                  placeholder="What was paid…"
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
              <div className="flex flex-col gap-1 sm:col-span-2">
                <Label className="text-xs font-semibold">Notes</Label>
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="h-9"
                  placeholder="Optional note…"
                  disabled={!canSave}
                />
              </div>
            </div>
            <DialogFooter className="gap-2 sm:justify-between">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                onClick={handleClear}
                disabled={!canSave}
              >
                <Eraser className="h-3.5 w-3.5 mr-1" />
                Clear
              </Button>
              <Button type="submit" size="sm" className="h-8 font-bold" disabled={saving || !canSave}>
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5 mr-1" />
                )}
                {editingId ? 'Update' : 'Save'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete expense?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{deleteTarget?.expenseNumber}</strong> (
              {deleteTarget ? formatAmount(deleteTarget.amount) : ''})?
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
