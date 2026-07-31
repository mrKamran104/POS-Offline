import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import { useEnsurePOSData } from '@/hooks/useEnsurePOSData';
import { usePermissions } from '@/hooks/usePermissions';
import { api } from '@/lib/api';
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
  PackagePlus,
  Truck,
  HandCoins,
  Download,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { SectionPanel } from '@/components/SectionPanel';
import { useShopLocale } from '@/hooks/useShopLocale';
import { Supplier } from '@/types/pos';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';
import { ListLoadingOverlay, ListEmptyRow, ListErrorBanner } from '@/components/list';
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import { SupplierPayablesPanel } from '@/pages/Payables';

const PAGE_SIZE = 50;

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
      <Label className="text-xs font-semibold text-foreground/80">{label}</Label>
      {children}
    </div>
  );
}

export default function Suppliers() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  useEnsurePOSData('suppliers');
  const { addSupplier, updateSupplier, deleteSupplier } = usePOS();
  const { can, canAccessPage, isAdmin } = usePermissions();
  const { formatMoney, formatDate } = useShopLocale();
  const { toast } = useToast();

  const canEdit = can('suppliers.create') || can('suppliers.edit');
  const canEditOpening = isAdmin;
  const showMaster = canAccessPage('suppliers');
  const showPayables = canAccessPage('payables');
  const urlSupplierId = searchParams.get('supplierId');
  const wantsPayments = searchParams.get('view') === 'payments';
  const payablesMode = showPayables && (Boolean(urlSupplierId) || wantsPayments || !showMaster);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openingLocked, setOpeningLocked] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [payablesRefreshKey, setPayablesRefreshKey] = useState(0);
  const nameRef = useRef<HTMLInputElement>(null);
  const requestIdRef = useRef(0);

  const [pageItems, setPageItems] = useState<Supplier[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);
  const selected = selectedId ? pageItems.find((s) => s.id === selectedId) || null : null;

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
    } catch (error: unknown) {
      if (reqId !== requestIdRef.current) return;
      setListError(getErrorMessage(error, 'Failed to load suppliers'));
      setPageItems([]);
      setTotal(0);
    } finally {
      if (reqId === requestIdRef.current) setListLoading(false);
    }
  }, []);

  useEffect(() => {
    if (payablesMode) return;
    const delay = searchTerm.trim() ? 250 : 0;
    const handle = window.setTimeout(() => {
      void loadPage(page, searchTerm);
    }, delay);
    return () => window.clearTimeout(handle);
  }, [page, searchTerm, loadPage, payablesMode]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleClear = () => {
    setSelectedId(null);
    setOpeningLocked(false);
    setForm(EMPTY);
    setTimeout(() => nameRef.current?.focus(), 40);
  };

  const load = (s: Supplier) => {
    setSelectedId(s.id);
    setOpeningLocked(!!s.openingLocked);
    setForm({
      name: s.name,
      phone: s.phone,
      email: s.email || '',
      company: s.company || '',
      address: s.address || '',
      notes: s.notes || '',
      openingBalance: String(s.openingBalance ?? 0),
    });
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
        toast({ title: 'Supplier updated' });
        await loadPage(page, searchTerm);
      } else {
        await addSupplier(payload);
        toast({ title: 'Supplier saved' });
        handleClear();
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
    if (!selectedId || !can('suppliers.delete')) return;
    try {
      await deleteSupplier(selectedId);
      toast({ title: 'Supplier deleted' });
      handleClear();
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
      setConfirmDelete(false);
    }
  };

  const handleExport = async () => {
    try {
      const result = await api.getSuppliersPage({
        q: searchTerm.trim() || undefined,
        limit: 5000,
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
      const capNote =
        (result.total || 0) > items.length
          ? ` · capped ${items.length}/${result.total} — narrow search for full export`
          : '';
      toast({ title: 'CSV exported', description: `${n} supplier(s)${capNote}` });
    } catch (error: unknown) {
      toast({
        title: 'Export failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirmDelete) return;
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
  }, [confirmDelete, form, selectedId, saving]);

  const formDisabled = selectedId ? !can('suppliers.edit') : !can('suppliers.create');

  const openPayables = (supplierId?: string | null) => {
    if (!showPayables) return;
    const next = new URLSearchParams(searchParams);
    next.set('view', 'payments');
    if (supplierId) next.set('supplierId', supplierId);
    else next.delete('supplierId');
    setSearchParams(next, { replace: true });
  };

  const backToSuppliers = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('view');
    next.delete('supplierId');
    setSearchParams(next, { replace: true });
  };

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
        <SupplierPayablesPanel
          key={payablesRefreshKey}
          initialSupplierId={urlSupplierId || selectedId}
        />
      </PageShell>
    );
  }

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Suppliers"
        icon={Truck}
        subtitle="Suppliers · Purchase parties"
        actions={
          <>
            {canEdit && (
              <Button
                type="button"
                size="sm"
                className="h-8 font-bold"
                disabled={saving || formDisabled}
                onClick={() => void handleSave()}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5 mr-1" />
                )}
                {selectedId ? 'Update' : 'Save'}
              </Button>
            )}
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={handleClear}>
              <Eraser className="h-3.5 w-3.5 mr-1" />
              Clear
            </Button>
            {can('suppliers.delete') && (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="h-8"
                disabled={!selectedId}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="h-3.5 w-3.5 mr-1" />
                Delete
              </Button>
            )}
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void handleExport()}>
              <Download className="h-3.5 w-3.5 mr-1" />
              Export CSV
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => navigate('/purchases')}
            >
              <PackagePlus className="h-3.5 w-3.5 mr-1" />
              Purchase
            </Button>
          </>
        }
      />
      <SectionPanel
        tone={selectedId ? 'edit' : 'inbound'}
        title={selectedId ? `Editing: ${selected?.name || form.name}` : 'New Supplier Entry'}
        icon={Truck}
        headerRight={
          selectedId ? (
            <Badge variant="secondary" className="normal-case font-normal">
              Edit Mode
            </Badge>
          ) : null
        }
        bodyClassName="p-3 grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-2.5"
      >
        <Field label="Supplier Name *" className="col-span-2">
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
        <Field label="Address" className="col-span-2 md:col-span-2">
          <Input
            value={form.address}
            onChange={(e) => setField('address', e.target.value)}
            className="h-9"
            disabled={formDisabled}
          />
        </Field>
        <Field label="Remarks" className="col-span-2 md:col-span-4">
          <Input
            value={form.notes}
            onChange={(e) => setField('notes', e.target.value)}
            className="h-9"
            placeholder="Optional"
            disabled={formDisabled}
          />
        </Field>
      </SectionPanel>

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
                {showPayables && <TableHead className="h-8 w-[96px] text-xs text-center">Payments</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageItems.length === 0 && !listLoading ? (
                <ListEmptyRow
                  colSpan={showPayables ? 8 : 7}
                  message={
                    listError
                      ? 'Could not load suppliers.'
                      : searchTerm.trim()
                        ? 'No suppliers match search.'
                        : 'No suppliers yet. Save a supplier above.'
                  }
                />
              ) : (
                pageItems.map((s) => {
                  const due = Number(s.due) || 0;
                  return (
                    <TableRow
                      key={s.id}
                      onClick={() => load(s)}
                      onDoubleClick={() => openPayables(s.id)}
                      className={cn(
                        'cursor-pointer text-sm',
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
                        {formatMoney(s.purchaseAmount ?? 0)}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'py-1.5 text-right font-bold tabular-nums',
                          due > 0 && 'text-destructive',
                          due < 0 && 'text-emerald-700'
                        )}
                      >
                        {formatMoney(due)}
                      </TableCell>
                      <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell">
                        {s.lastPurchaseAt ? formatDate(s.lastPurchaseAt, 'short') : '—'}
                      </TableCell>
                      {showPayables && (
                        <TableCell className="py-1.5 text-center">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                            onClick={(e) => {
                              e.stopPropagation();
                              openPayables(s.id);
                            }}
                          >
                            <HandCoins className="h-3.5 w-3.5 mr-1" />
                            Open
                          </Button>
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
        <Hotkey keys="F2" label="Name Focus" />
        <Hotkey keys="F8" label="Clear" />
        <Hotkey keys="F9" label="Save / Update" />
        {showPayables && <Hotkey keys="Dbl-click" label="Open payments" />}
      </HotkeyBar>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete supplier?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{selected?.name || form.name}</strong>? Blocked if purchases, returns, payments, or
              open due exist — clear payables first.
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
