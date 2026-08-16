import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import { useEnsurePOSData } from '@/hooks/useEnsurePOSData';
import { usePermissions } from '@/hooks/usePermissions';
import { api } from '@/lib/api';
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Save,
  Trash2,
  Eraser,
  Search,
  Loader2,
  Truck,
  HandCoins,
  Download,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  ArrowLeft,
  Wallet,
  BookOpen,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { Supplier } from '@/types/pos';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';
import { ListLoadingOverlay, ListEmptyRow, ListErrorBanner } from '@/components/list';
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import { SupplierPayablesPanel } from '@/pages/Payables';
import { SupplierLedgerPanel } from '@/components/suppliers/SupplierLedgerPanel';

const PAGE_SIZE = 50;
const PREVIEW_CAP = 500;

type FormState = {
  name: string;
  phone: string;
  email: string;
  company: string;
  address: string;
  notes: string;
  openingBalance: string;
};

const EMPTY: FormState = {
  name: '',
  phone: '',
  email: '',
  company: '',
  address: '',
  notes: '',
  openingBalance: '0',
};

function supplierToForm(s: Supplier): FormState {
  return {
    name: s.name,
    phone: s.phone,
    email: s.email || '',
    company: s.company || '',
    address: s.address || '',
    notes: s.notes || '',
    openingBalance: String(s.openingBalance ?? 0),
  };
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-1 min-w-0', className)}>
      <Label className="text-xs font-semibold text-foreground/80 whitespace-nowrap">{label}</Label>
      {children}
    </div>
  );
}

export default function Suppliers() {
  const [searchParams, setSearchParams] = useSearchParams();
  useEnsurePOSData('suppliers');
  const { addSupplier, updateSupplier, deleteSupplier } = usePOS();
  const { can, canAccessPage, isAdmin } = usePermissions();
  const { formatAmount, formatDate } = useShopLocale();
  const { toast } = useToast();

  const canEditOpening = isAdmin;
  const showMaster = canAccessPage('suppliers');
  const showPayables = canAccessPage('payables');
  const urlSupplierId = searchParams.get('supplierId');
  const wantsPayments = searchParams.get('view') === 'payments';
  const ledgerMode = Boolean(urlSupplierId && showPayables);
  const payablesMode =
    !ledgerMode && showPayables && (wantsPayments || !showMaster);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [formOpen, setFormOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [openingLocked, setOpeningLocked] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const editingIdRef = useRef<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null);
  const [payablesRefreshKey, setPayablesRefreshKey] = useState(0);
  const nameRef = useRef<HTMLInputElement>(null);
  const requestIdRef = useRef(0);

  const [pageItems, setPageItems] = useState<Supplier[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [summary, setSummary] = useState({
    total: 0,
    withPurchases: 0,
    totalPurchases: 0,
    totalDue: 0,
  });

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);
  const selected =
    selectedSupplier ||
    (selectedId ? pageItems.find((s) => s.id === selectedId) || null : null);

  const loadPage = useCallback(async (nextPage: number, q: string) => {
    const reqId = ++requestIdRef.current;
    setListLoading(true);
    setListError(null);
    try {
      const result = await api.getSuppliersPage({
        q: q.trim() || undefined,
        limit: PAGE_SIZE,
        offset: nextPage * PAGE_SIZE,
      });
      if (reqId !== requestIdRef.current) return;
      const items = (result.items || []) as Supplier[];
      const nextTotal = Number(result.total) || 0;
      const maxPage = Math.max(0, Math.ceil(nextTotal / PAGE_SIZE) - 1);
      if (nextPage > maxPage && nextTotal > 0) {
        setPage(maxPage);
        return;
      }
      setPageItems(items);
      setTotal(nextTotal);
      setSummary({
        total: Number(result.summary?.total ?? nextTotal) || 0,
        withPurchases: Number(result.summary?.withPurchases) || 0,
        totalPurchases: Number(result.summary?.totalPurchases) || 0,
        totalDue: Number(result.summary?.totalDue) || 0,
      });
    } catch (error: unknown) {
      if (reqId !== requestIdRef.current) return;
      setListError(getErrorMessage(error, 'Failed to load suppliers'));
      setPageItems([]);
      setTotal(0);
      setSummary({ total: 0, withPurchases: 0, totalPurchases: 0, totalDue: 0 });
    } finally {
      if (reqId === requestIdRef.current) setListLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ledgerMode || payablesMode) return;
    const delay = searchTerm.trim() ? 250 : 0;
    const handle = window.setTimeout(() => {
      void loadPage(page, searchTerm);
    }, delay);
    return () => window.clearTimeout(handle);
  }, [page, searchTerm, loadPage, ledgerMode, payablesMode]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const resetForm = () => {
    editingIdRef.current = null;
    setSelectedId(null);
    setSelectedSupplier(null);
    setOpeningLocked(false);
    setForm(EMPTY);
  };

  const closeFormDialog = () => {
    setFormOpen(false);
    resetForm();
  };

  const openNewSupplier = () => {
    resetForm();
    setFormOpen(true);
    setTimeout(() => nameRef.current?.focus(), 50);
  };

  const loadSupplier = (s: Supplier) => {
    editingIdRef.current = s.id;
    setSelectedId(s.id);
    setSelectedSupplier(s);
    setForm(supplierToForm(s));
    setOpeningLocked(!!s.openingLocked);
    setFormOpen(true);
    setTimeout(() => nameRef.current?.focus(), 50);
    if (s.openingLocked == null) {
      void api
        .getSupplier(s.id)
        .then((raw) => {
          const full = raw as Supplier;
          if (editingIdRef.current !== s.id) return;
          setSelectedSupplier(full);
          setForm(supplierToForm(full));
          setOpeningLocked(!!full.openingLocked);
        })
        .catch(() => {
          /* keep list row */
        });
    }
  };

  const handleClear = () => {
    if (selectedId && selectedSupplier) {
      setForm(supplierToForm(selectedSupplier));
      setOpeningLocked(!!selectedSupplier.openingLocked);
    } else {
      setForm(EMPTY);
    }
    setTimeout(() => nameRef.current?.focus(), 50);
  };

  const handleSave = async () => {
    if (savingRef.current) return;
    if (!form.name.trim() || !form.phone.trim()) {
      toast({ title: 'Supplier name and phone required', variant: 'destructive' });
      return;
    }
    if (!can(selectedId ? 'suppliers.edit' : 'suppliers.create')) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      return;
    }

    const opening = Math.max(0, parseFloat(form.openingBalance) || 0);
    const payload = {
      name: form.name.trim(),
      phone: form.phone.trim(),
      email: form.email.trim() || undefined,
      company: form.company.trim(),
      address: form.address.trim() || undefined,
      notes: form.notes.trim() || undefined,
      ...(canEditOpening ? { openingBalance: opening } : {}),
    };

    savingRef.current = true;
    setSaving(true);
    try {
      if (selectedId) {
        await updateSupplier(selectedId, payload);
        toast({ title: 'Supplier updated', description: payload.name });
        closeFormDialog();
        await loadPage(page, searchTerm);
      } else {
        await addSupplier(payload);
        toast({ title: 'Supplier saved', description: payload.name });
        closeFormDialog();
        if (page !== 0) setPage(0);
        else await loadPage(0, searchTerm);
      }
    } catch (error: unknown) {
      toast({
        title: 'Save failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !can('suppliers.delete')) return;
    const id = deleteTarget.id;
    try {
      const name = deleteTarget.name || 'Supplier';
      await deleteSupplier(id);
      toast({ title: 'Supplier deleted', description: name });
      if (selectedId === id) closeFormDialog();
      const nextTotal = Math.max(0, total - 1);
      const maxPage = Math.max(0, Math.ceil(nextTotal / PAGE_SIZE) - 1);
      const nextPage = Math.min(page, maxPage);
      if (nextPage !== page) setPage(nextPage);
      else await loadPage(nextPage, searchTerm);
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

  const handleExport = async () => {
    try {
      const result = await api.getSuppliersPage({
        q: searchTerm.trim() || undefined,
        limit: PREVIEW_CAP,
        offset: 0,
      });
      const items = (result.items || []) as Supplier[];
      const n = downloadCsv(
        `suppliers-${todayCsvStamp()}.csv`,
        [
          { key: 'name', label: 'Name' },
          { key: 'phone', label: 'Phone' },
          { key: 'company', label: 'Company' },
          { key: 'email', label: 'Email' },
          { key: 'address', label: 'Address' },
          { key: 'opening', label: 'Opening' },
          { key: 'bills', label: 'Purchases' },
          { key: 'amount', label: 'Amount' },
          { key: 'due', label: 'Due' },
        ],
        items.map((s) => ({
          name: s.name,
          phone: s.phone,
          company: s.company || '',
          email: s.email || '',
          address: s.address || '',
          opening: String(s.openingBalance ?? 0),
          bills: String(s.bills ?? 0),
          amount: String(s.purchaseAmount ?? 0),
          due: String(s.due ?? 0),
        }))
      );
      if ((result.total || 0) > items.length) {
        toast({
          title: 'CSV limited',
          description: `Exported first ${n} of ${result.total}. Narrow search for a full export.`,
        });
      } else {
        toast({ title: 'CSV exported', description: `${n} supplier(s)` });
      }
    } catch (error: unknown) {
      toast({
        title: 'Export failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    }
  };

  useEffect(() => {
    if (ledgerMode || payablesMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (deleteTarget) return;
      if (!formOpen) return;
      if (e.key === 'F2') {
        e.preventDefault();
        nameRef.current?.focus();
      }
      if (e.key === 'F8') {
        e.preventDefault();
        handleClear();
      }
      if (e.key === 'F9') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleteTarget, formOpen, form, selectedId, saving, page, searchTerm, ledgerMode, payablesMode]);

  const formDisabled = selectedId ? !can('suppliers.edit') : !can('suppliers.create');
  const canEditRow = showMaster && can('suppliers.edit');
  const canDeleteRow = showMaster && can('suppliers.delete');
  const showActions = canEditRow || canDeleteRow || showPayables;
  const colSpan = 7 + (showActions ? 1 : 0);
  const csvDisabled = total === 0;

  const handleRefresh = () => {
    void loadPage(page, searchTerm);
  };

  const openSupplierAccount = (supplierId: string) => {
    if (!showPayables) return;
    const next = new URLSearchParams(searchParams);
    next.set('supplierId', supplierId);
    next.delete('view');
    setSearchParams(next, { replace: true });
  };

  const openPaymentsRegister = () => {
    if (!showPayables) return;
    const next = new URLSearchParams(searchParams);
    next.set('view', 'payments');
    next.delete('supplierId');
    setSearchParams(next, { replace: true });
  };

  const backToSuppliers = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('view');
    next.delete('supplierId');
    setSearchParams(next, { replace: true });
  };

  const ledgerSupplierName = pageItems.find((s) => s.id === urlSupplierId)?.name;

  if (ledgerMode && urlSupplierId) {
    return (
      <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
        <PageTitleBar
          title="Supplier account"
          icon={Wallet}
          subtitle="Payable ledger · Payments · Running balance"
          actions={
            showMaster ? (
              <Button type="button" size="sm" variant="outline" className="h-8" onClick={backToSuppliers}>
                <ArrowLeft className="h-3.5 w-3.5 mr-1" />
                Back to Suppliers
              </Button>
            ) : null
          }
        />
        <SupplierLedgerPanel supplierId={urlSupplierId} supplierName={ledgerSupplierName} />
      </PageShell>
    );
  }

  if (payablesMode) {
    return (
      <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
        <PageTitleBar
          title="Supplier Payments"
          icon={HandCoins}
          subtitle="Suppliers · Payments and payable ledger"
          actions={
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                onClick={() => setPayablesRefreshKey((v) => v + 1)}
              >
                <RefreshCw className="h-3.5 w-3.5 mr-1" />
                Refresh
              </Button>
              {showMaster && (
                <Button type="button" size="sm" variant="outline" className="h-8" onClick={backToSuppliers}>
                  <Truck className="h-3.5 w-3.5 mr-1" />
                  Back to Suppliers
                </Button>
              )}
            </>
          }
        />
        <SupplierPayablesPanel key={payablesRefreshKey} />
      </PageShell>
    );
  }

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Suppliers"
        icon={Truck}
        actions={
          <>
            {can('suppliers.create') && (
              <Button type="button" size="sm" className="h-8 font-bold" onClick={openNewSupplier}>
                <Plus className="h-3.5 w-3.5 mr-1" />
                New
              </Button>
            )}
            {showPayables && (
              <Button type="button" size="sm" variant="outline" className="h-8" onClick={openPaymentsRegister}>
                <HandCoins className="h-3.5 w-3.5 mr-1" />
                Supplier Payments
              </Button>
            )}
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={handleRefresh}>
              <RefreshCw className="h-3.5 w-3.5 mr-1" />
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={csvDisabled}
              onClick={() => void handleExport()}
            >
              <Download className="h-3.5 w-3.5 mr-1" />
              Export CSV
            </Button>
          </>
        }
      />

      <div className="shrink-0 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Suppliers</p>
          <p className="text-lg font-bold tabular-nums">{summary.total}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">With purchases</p>
          <p className="text-lg font-bold tabular-nums">{summary.withPurchases}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Total purchases (filtered)</p>
          <p className="text-lg font-bold tabular-nums text-primary">
            {formatAmount(summary.totalPurchases)}
          </p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Total due (filtered)</p>
          <p className="text-lg font-bold tabular-nums text-primary">{formatAmount(summary.totalDue)}</p>
        </div>
      </div>

      <div className="relative shrink-0">
        <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchTerm}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            setPage(0);
          }}
          placeholder="Search supplier, phone, company, address…"
          className="h-9 pl-9"
        />
      </div>

      {listError && (
        <ListErrorBanner message={listError} onRetry={() => void loadPage(page, searchTerm)} />
      )}

      <div className="relative flex min-h-0 flex-1 flex-col rounded-md border overflow-hidden bg-card">
        {listLoading && <ListLoadingOverlay />}
        <div className="flex shrink-0 items-center justify-between border-b bg-muted/50 px-3 py-1.5">
          <span className="text-xs font-bold uppercase text-muted-foreground">Supplier List</span>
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
        <div className="app-h-scroll min-h-0 flex-1">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-8 text-xs">Supplier</TableHead>
                <TableHead className="h-8 text-xs">Phone</TableHead>
                <TableHead className="h-8 text-xs hidden md:table-cell">Company</TableHead>
                <TableHead className="h-8 text-center text-xs">Purchases</TableHead>
                <TableHead className="h-8 text-right text-xs">Amount</TableHead>
                <TableHead className="h-8 text-right text-xs">Due</TableHead>
                <TableHead className="h-8 text-xs hidden sm:table-cell">Last</TableHead>
                {showActions && <TableHead className="h-8 w-[148px] text-xs text-center"> </TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageItems.length === 0 && !listLoading ? (
                <ListEmptyRow
                  colSpan={colSpan}
                  message={
                    listError
                      ? 'Could not load suppliers.'
                      : searchTerm.trim()
                        ? 'No suppliers match search.'
                        : can('suppliers.create')
                          ? 'No suppliers yet. Click New to add a supplier.'
                          : 'No suppliers yet.'
                  }
                />
              ) : (
                pageItems.map((s) => {
                  const due = Number(s.due) || 0;
                  return (
                    <TableRow
                      key={s.id}
                      onDoubleClick={() => showPayables && openSupplierAccount(s.id)}
                      className={cn(
                        'text-sm',
                        selectedId === s.id && 'bg-primary/10 hover:bg-primary/15'
                      )}
                    >
                      <TableCell className="py-1.5 font-medium">{s.name}</TableCell>
                      <TableCell className="py-1.5 font-mono text-xs">{s.phone}</TableCell>
                      <TableCell className="py-1.5 hidden md:table-cell text-muted-foreground">
                        {s.company || '—'}
                      </TableCell>
                      <TableCell className="py-1.5 text-center tabular-nums">{s.bills ?? 0}</TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatAmount(s.purchaseAmount ?? 0)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'py-1.5 text-right font-bold tabular-nums',
                          due > 0 && 'text-destructive',
                          due < 0 && 'text-emerald-700',
                          due === 0 && 'text-muted-foreground font-normal'
                        )}
                      >
                        {due !== 0 ? formatAmount(due) : '—'}
                      </TableCell>
                      <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell">
                        {s.lastPurchaseAt ? formatDate(s.lastPurchaseAt, 'short') : '—'}
                      </TableCell>
                      {showActions && (
                        <TableCell className="py-1.5">
                          <div className="flex items-center justify-end gap-0.5">
                            {canEditRow && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                onClick={() => loadSupplier(s)}
                                aria-label={`Edit ${s.name}`}
                                title="Edit"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {canDeleteRow && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-destructive"
                                onClick={() => setDeleteTarget(s)}
                                aria-label={`Delete ${s.name}`}
                                title="Delete"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {showPayables && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs"
                                onClick={() => openSupplierAccount(s.id)}
                              >
                                <BookOpen className="h-3.5 w-3.5 mr-1" />
                                Account
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })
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
                disabled={listLoading || page <= 0}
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
                disabled={listLoading || page >= totalPages - 1}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <HotkeyBar hint="Suppliers">
        {formOpen && <Hotkey keys="F2" label="Name Focus" />}
        {formOpen && <Hotkey keys="F8" label="Clear" />}
        {formOpen && <Hotkey keys="F9" label="Save / Update" />}
        {showPayables && <Hotkey keys="Dbl-click" label="Open account" />}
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
                {selectedId ? `Edit ${selected?.name || 'supplier'}` : 'New supplier'}
              </DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2.5 pt-2 pb-2">
              <Field label="Supplier Name *" className="sm:col-span-2">
                <Input
                  ref={nameRef}
                  value={form.name}
                  onChange={(e) => setField('name', e.target.value)}
                  className="h-9"
                  disabled={formDisabled}
                />
              </Field>
              <Field label="Phone *">
                <Input
                  value={form.phone}
                  onChange={(e) => setField('phone', e.target.value)}
                  className="h-9"
                  disabled={formDisabled}
                />
              </Field>
              <Field label="Company / Brand">
                <Input
                  value={form.company}
                  onChange={(e) => setField('company', e.target.value)}
                  className="h-9"
                  disabled={formDisabled}
                />
              </Field>
              <Field label="Email">
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setField('email', e.target.value)}
                  className="h-9"
                  disabled={formDisabled}
                />
              </Field>
              <Field label="Opening balance">
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.openingBalance}
                  onChange={(e) => setField('openingBalance', e.target.value)}
                  className="h-9"
                  disabled={formDisabled || !canEditOpening || (!!selectedId && openingLocked)}
                  title={
                    !canEditOpening
                      ? 'Only admin can set opening balance'
                      : selectedId && openingLocked
                        ? 'Locked after purchases / returns / payments'
                        : undefined
                  }
                />
              </Field>
              <Field label="Address" className="sm:col-span-2">
                <Input
                  value={form.address}
                  onChange={(e) => setField('address', e.target.value)}
                  className="h-9"
                  disabled={formDisabled}
                />
              </Field>
              <Field label="Remarks" className="sm:col-span-2">
                <Input
                  value={form.notes}
                  onChange={(e) => setField('notes', e.target.value)}
                  className="h-9"
                  placeholder="Optional"
                  disabled={formDisabled}
                />
              </Field>
            </div>
            <DialogFooter className="gap-2 sm:justify-between">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                onClick={handleClear}
                disabled={formDisabled}
              >
                <Eraser className="h-3.5 w-3.5 mr-1" />
                Clear
              </Button>
              <Button
                type="submit"
                size="sm"
                className="h-8 font-bold"
                disabled={saving || formDisabled}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5 mr-1" />
                )}
                {selectedId ? 'Update' : 'Save'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete supplier?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{deleteTarget?.name}</strong>
              {deleteTarget?.phone ? ` (${deleteTarget.phone})` : ''}? Blocked if purchases,
              returns, payments, or open due exist — clear payables first.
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
