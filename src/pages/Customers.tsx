import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import { usePermissions } from '@/hooks/usePermissions';
import { useConfirmTarget } from '@/hooks/useConfirmTarget';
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
  Search,
  Loader2,
  Users,
  ChevronLeft,
  ChevronRight,
  Download,
  Wallet,
  Hourglass,
  ArrowLeft,
  BookOpen,
  Eye,
  RefreshCw,
  Pencil,
  Plus,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { CustomerLedgerPanel } from '@/components/customers/CustomerLedgerPanel';
import {
  AgingOverviewPanel,
  type AgingOverviewHandle,
} from '@/components/customers/AgingOverviewPanel';
import { useShopLocale } from '@/hooks/useShopLocale';
import type { CreditBalanceRow, Customer } from '@/types/pos';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import { ListLoadingOverlay, ListEmptyRow, ListErrorBanner } from '@/components/list';

type CustomerRow = Customer & {
  bills?: number;
  spent?: number;
  lastAt?: string;
};

type AgingInfo = {
  daysOutstanding: number;
  bucket: string;
};

const PAGE_SIZE = 50;
const PREVIEW_CAP = 1000;

type FormState = {
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  openingBalance: string;
  creditLimit: string;
};

const EMPTY_FORM: FormState = {
  name: '',
  phone: '',
  email: '',
  address: '',
  notes: '',
  openingBalance: '0',
  creditLimit: '0',
};

type BalanceFilter = 'all' | 'withBalance' | 'overdue';

function customerToForm(c: Customer): FormState {
  return {
    name: c.name,
    phone: c.phone,
    email: c.email || '',
    address: c.address || '',
    notes: c.notes || '',
    openingBalance: String(c.openingBalance ?? 0),
    creditLimit: String(c.creditLimit ?? 0),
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

function isOverdue(info?: AgingInfo | null, balance?: number): boolean {
  if (balance != null && balance <= 0) return false;
  if (!info) return false;
  return info.daysOutstanding > 30 || (info.bucket !== '0-30' && info.bucket !== 'current');
}

function matchesCustomerSearch(
  term: string,
  row: { name?: string; customerName?: string; phone?: string; email?: string; address?: string }
) {
  const q = term.trim().toLowerCase();
  if (!q) return true;
  const name = (row.name || row.customerName || '').toLowerCase();
  const phone = (row.phone || '').toLowerCase();
  const email = (row.email || '').toLowerCase();
  const address = (row.address || '').toLowerCase();
  const qDigits = q.replace(/\D/g, '');
  const phoneDigits = (row.phone || '').replace(/\D/g, '');
  return (
    name.includes(q) ||
    phone.includes(q) ||
    email.includes(q) ||
    address.includes(q) ||
    (qDigits.length > 0 && phoneDigits.includes(qDigits))
  );
}

export default function Customers() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { addCustomer, updateCustomer, deleteCustomer } = usePOS();
  const { can, canAccessPage, isAdmin } = usePermissions();
  const { formatAmount, formatDate } = useShopLocale();
  const { toast } = useToast();

  const showMaster = canAccessPage('customers');
  const showCredit = canAccessPage('credit');
  const showAging = canAccessPage('agingReport');
  const canEditOpening = isAdmin;

  const urlCustomerId = searchParams.get('customerId');
  const urlWantsAging = searchParams.get('view') === 'aging';

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formOpen, setFormOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRow | null>(null);
  const [openingLocked, setOpeningLocked] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [saving, setSaving] = useState(false);
  // Synchronous lock — `saving` state only flips on the next render, so a double
  // F9/Enter within the same tick can both slip past a state-only guard and
  // create two customers.
  const savingRef = useRef(false);
  const editingIdRef = useRef<string | null>(null);
  const formOpenRef = useRef(false);
  const {
    target: deleteTarget,
    open: deleteOpen,
    ask: askDelete,
    close: closeDeleteDialog,
    onOpenChange: onDeleteOpenChange,
  } = useConfirmTarget<CustomerRow>();
  const [pageItems, setPageItems] = useState<CustomerRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [summary, setSummary] = useState({ total: 0, withSales: 0, totalSpent: 0 });
  const [balanceFilter, setBalanceFilter] = useState<BalanceFilter>('all');
  const [balancesById, setBalancesById] = useState<Record<string, number>>({});
  const [agingById, setAgingById] = useState<Record<string, AgingInfo>>({});
  const [creditRows, setCreditRows] = useState<CreditBalanceRow[]>([]);
  const [filterPageItems, setFilterPageItems] = useState<CustomerRow[]>([]);
  const [filterLoading, setFilterLoading] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const requestIdRef = useRef(0);
  const agingRef = useRef<AgingOverviewHandle>(null);

  const ledgerMode = Boolean(urlCustomerId && showCredit);
  const agingMode =
    !ledgerMode &&
    showAging &&
    (urlWantsAging || (!showMaster && !showCredit && showAging));
  const usingBalanceFilter = showCredit && balanceFilter !== 'all';

  const selected =
    selectedCustomer ||
    (selectedId
      ? pageItems.find((c) => c.id === selectedId) ||
        filterPageItems.find((c) => c.id === selectedId) ||
        null
      : null);

  const openLedger = useCallback(
    (customerId: string) => {
      if (!showCredit) return;
      const next = new URLSearchParams(searchParams);
      next.set('customerId', customerId);
      next.delete('view');
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams, showCredit]
  );

  const backToCustomers = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete('customerId');
    next.delete('view');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const openAging = useCallback(() => {
    if (!showAging) return;
    const next = new URLSearchParams(searchParams);
    next.delete('customerId');
    next.set('view', 'aging');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, showAging]);

  const clearAging = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete('view');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const loadCreditEnrichment = useCallback(async () => {
    if (!showCredit && !showAging) return;
    try {
      const tasks: Promise<void>[] = [];
      if (showCredit) {
        tasks.push(
          api.getCreditBalances().then((raw) => {
            const rows = raw as CreditBalanceRow[];
            setCreditRows(rows);
            const map: Record<string, number> = {};
            for (const r of rows) map[r.customerId] = r.balance;
            setBalancesById(map);
          })
        );
      }
      if (showAging || showCredit) {
        tasks.push(
          api
            .getAgingReport()
            .then((raw) => {
              const data = raw as { rows?: Array<{ customerId: string; daysOutstanding: number; bucket: string }> };
              const map: Record<string, AgingInfo> = {};
              for (const r of data?.rows || []) {
                map[r.customerId] = {
                  daysOutstanding: r.daysOutstanding,
                  bucket: r.bucket,
                };
              }
              setAgingById(map);
            })
            .catch(() => {
              setAgingById({});
            })
        );
      }
      await Promise.all(tasks);
    } catch {
      // enrichment is optional
    }
  }, [showCredit, showAging]);

  useEffect(() => {
    if (ledgerMode || agingMode) return;
    void loadCreditEnrichment();
  }, [ledgerMode, agingMode, loadCreditEnrichment]);

  const loadPage = useCallback(async (nextPage: number, q: string) => {
    const reqId = ++requestIdRef.current;
    setListLoading(true);
    setListError(null);
    try {
      const result = await api.getCustomersPage({
        q: q.trim() || undefined,
        limit: PAGE_SIZE,
        offset: nextPage * PAGE_SIZE,
      });
      if (reqId !== requestIdRef.current) return;
      const items = (result.items || []) as CustomerRow[];
      setPageItems(items);
      setTotal(Number(result.total) || 0);
      setSummary({
        total: Number(result.summary?.total ?? result.total) || 0,
        withSales: Number(result.summary?.withSales) || 0,
        totalSpent: Number(result.summary?.totalSpent) || 0,
      });
    } catch (error: unknown) {
      if (reqId !== requestIdRef.current) return;
      setListError(getErrorMessage(error, 'Failed to load customers'));
      setPageItems([]);
      setTotal(0);
      setSummary({ total: 0, withSales: 0, totalSpent: 0 });
    } finally {
      if (reqId === requestIdRef.current) setListLoading(false);
    }
  }, []);

  const loadFilterPage = useCallback(async (ids: string[]) => {
    if (!ids.length) {
      setFilterPageItems([]);
      setFilterLoading(false);
      return;
    }
    setFilterLoading(true);
    setListError(null);
    try {
      const result = await api.getCustomersByIds(ids);
      setFilterPageItems((result.items || []) as CustomerRow[]);
    } catch (error: unknown) {
      setListError(getErrorMessage(error, 'Failed to load customers'));
      setFilterPageItems([]);
    } finally {
      setFilterLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ledgerMode || agingMode) return;
    if (balanceFilter !== 'all') return;
    const delay = searchTerm.trim() ? 250 : 0;
    const handle = window.setTimeout(() => {
      void loadPage(page, searchTerm);
    }, delay);
    return () => window.clearTimeout(handle);
  }, [page, searchTerm, loadPage, ledgerMode, agingMode, balanceFilter]);

  const filteredCreditList = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    // Include credit balances (negative AR) — not only positive due
    let rows = creditRows.filter((r) => Math.abs(r.balance) > 0.001);
    if (balanceFilter === 'overdue') {
      rows = rows.filter((r) => r.balance > 0.001 && isOverdue(agingById[r.customerId], r.balance));
    }
    if (term) {
      rows = rows.filter((r) => matchesCustomerSearch(term, r));
    }
    return rows;
  }, [creditRows, balanceFilter, agingById, searchTerm]);

  const creditPageRows = useMemo(
    () => filteredCreditList.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
    [filteredCreditList, page]
  );

  const creditPageIds = useMemo(
    () => creditPageRows.map((r) => r.customerId).join(','),
    [creditPageRows]
  );

  const filterDueTotal = useMemo(
    () => filteredCreditList.reduce((s, r) => s + (Number(r.balance) || 0), 0),
    [filteredCreditList]
  );

  const filterOverdueCount = useMemo(
    () =>
      filteredCreditList.filter(
        (r) => r.balance > 0.001 && isOverdue(agingById[r.customerId], r.balance)
      ).length,
    [filteredCreditList, agingById]
  );

  const listTotal = usingBalanceFilter ? filteredCreditList.length : total;
  const totalPages = Math.max(1, Math.ceil(listTotal / PAGE_SIZE) || 1);

  const displayRows = useMemo(() => {
    if (!usingBalanceFilter) return pageItems;
    const byId = new Map(filterPageItems.map((c) => [c.id, c]));
    return creditPageRows.map((r) => {
      const master = byId.get(r.customerId);
      return {
        id: r.customerId,
        name: master?.name || r.customerName,
        phone: master?.phone || r.phone || '',
        email: master?.email,
        address: master?.address,
        notes: master?.notes,
        openingBalance: master?.openingBalance ?? r.openingBalance ?? 0,
        bills: master?.bills ?? 0,
        spent: master?.spent ?? 0,
        lastAt: master?.lastAt,
        openingLocked: master?.openingLocked,
        createdAt: master?.createdAt || '',
        updatedAt: master?.updatedAt || '',
      } as CustomerRow;
    });
  }, [usingBalanceFilter, pageItems, filterPageItems, creditPageRows]);

  useEffect(() => {
    if (ledgerMode || agingMode || !usingBalanceFilter) return;
    const maxPage = Math.max(0, Math.ceil(filteredCreditList.length / PAGE_SIZE) - 1);
    if (page > maxPage) setPage(maxPage);
  }, [ledgerMode, agingMode, usingBalanceFilter, filteredCreditList.length, page]);

  useEffect(() => {
    if (ledgerMode || agingMode) return;
    if (!usingBalanceFilter) {
      setFilterPageItems([]);
      setFilterLoading(false);
      return;
    }
    const ids = creditPageIds ? creditPageIds.split(',').filter(Boolean) : [];
    void loadFilterPage(ids);
  }, [ledgerMode, agingMode, usingBalanceFilter, creditPageIds, loadFilterPage]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const resetForm = () => {
    editingIdRef.current = null;
    setSelectedId(null);
    setSelectedCustomer(null);
    setOpeningLocked(false);
    setForm(EMPTY_FORM);
  };

  const closeFormDialog = () => {
    // Close first; clear fields after dialog exit animation so values don't flash empty.
    formOpenRef.current = false;
    setFormOpen(false);
    window.setTimeout(() => {
      if (!formOpenRef.current) resetForm();
    }, 220);
  };

  const openNewCustomer = () => {
    resetForm();
    formOpenRef.current = true;
    setFormOpen(true);
    setTimeout(() => nameRef.current?.focus(), 50);
  };

  const loadCustomer = (customer: CustomerRow) => {
    editingIdRef.current = customer.id;
    setSelectedId(customer.id);
    setSelectedCustomer(customer);
    setForm(customerToForm(customer));
    setOpeningLocked(!!customer.openingLocked);
    formOpenRef.current = true;
    setFormOpen(true);
    setTimeout(() => nameRef.current?.focus(), 50);
    if (customer.openingLocked == null) {
      void api
        .getCustomer(customer.id)
        .then((raw) => {
          const full = raw as CustomerRow;
          if (editingIdRef.current !== customer.id) return;
          setSelectedCustomer(full);
          setForm(customerToForm(full));
          setOpeningLocked(!!full.openingLocked);
        })
        .catch(() => {
          /* keep list row */
        });
    }
  };

  const handleSave = async () => {
    if (savingRef.current) return;
    const name = form.name.trim();
    const phone = form.phone.trim();
    if (!name || !phone) {
      toast({ title: 'Customer name and phone required', variant: 'destructive' });
      return;
    }

    if (!can(selectedId ? 'customers.edit' : 'customers.create')) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      return;
    }

    const payload = {
      name,
      phone,
      email: form.email.trim() || undefined,
      address: form.address.trim() || undefined,
      notes: form.notes.trim() || undefined,
      creditLimit: Math.max(0, parseFloat(form.creditLimit) || 0),
      ...(canEditOpening
        ? { openingBalance: Math.max(0, parseFloat(form.openingBalance) || 0) }
        : {}),
    };

    savingRef.current = true;
    setSaving(true);
    try {
      if (selectedId) {
        const updated = await updateCustomer(selectedId, payload);
        setSelectedCustomer((prev) => ({ ...(prev || {}), ...updated }));
        toast({ title: 'Customer updated', description: name });
        closeFormDialog();
        if (usingBalanceFilter) {
          const ids = creditPageIds ? creditPageIds.split(',').filter(Boolean) : [];
          await loadFilterPage(ids);
        } else {
          await loadPage(page, searchTerm);
        }
      } else {
        await addCustomer(payload);
        toast({ title: 'Customer saved', description: name });
        closeFormDialog();
        if (page !== 0) setPage(0);
        else if (usingBalanceFilter) {
          const ids = creditPageIds ? creditPageIds.split(',').filter(Boolean) : [];
          await loadFilterPage(ids);
        } else {
          await loadPage(0, searchTerm);
        }
      }
      void loadCreditEnrichment();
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
    if (!deleteTarget || !can('customers.delete')) return;
    const id = deleteTarget.id;
    try {
      const name = deleteTarget.name || 'Customer';
      await deleteCustomer(id);
      toast({ title: 'Customer deleted', description: name });
      if (selectedId === id) closeFormDialog();
      const nextTotal = Math.max(0, total - 1);
      const maxPage = Math.max(0, Math.ceil(nextTotal / PAGE_SIZE) - 1);
      const nextPage = Math.min(page, maxPage);
      if (usingBalanceFilter) {
        const ids = creditPageIds ? creditPageIds.split(',').filter(Boolean) : [];
        await loadFilterPage(ids);
      } else if (nextPage !== page) {
        setPage(nextPage);
      } else {
        await loadPage(nextPage, searchTerm);
      }
      void loadCreditEnrichment();
    } catch (error: unknown) {
      toast({
        title: 'Delete failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      closeDeleteDialog();
    }
  };

  useEffect(() => {
    if (ledgerMode || agingMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (deleteTarget) return;
      if (!formOpen) return;
      if (e.key === 'F2') {
        e.preventDefault();
        nameRef.current?.focus();
      }
      if (e.key === 'F9') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleteTarget, formOpen, form, selectedId, ledgerMode, agingMode, saving, page, searchTerm, balanceFilter]);

  const ledgerCustomerName = selectedCustomer?.name || selected?.name;

  // ——— Ledger mode (like Sale Return) ———
  if (ledgerMode && urlCustomerId) {
    return (
      <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
        <PageTitleBar
          title="Customer account"
          icon={Wallet}
          subtitle="Credit ledger · Collections · Running balance"
          actions={
            <>
              <Button type="button" size="sm" variant="outline" className="h-8" onClick={backToCustomers}>
                <ArrowLeft className="h-3.5 w-3.5 mr-1" />
                Back to Customers
              </Button>
            </>
          }
        />
        <CustomerLedgerPanel
          customerId={urlCustomerId}
          customerName={ledgerCustomerName}
          onBack={backToCustomers}
        />
      </PageShell>
    );
  }

  // ——— Aging overview mode ———
  if (agingMode) {
    return (
      <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
        <PageTitleBar
          title="Receivables Aging"
          icon={Hourglass}
          subtitle="Customer credit by days outstanding"
          actions={
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                onClick={() => agingRef.current?.refresh()}
              >
                <RefreshCw className="h-3.5 w-3.5 mr-1" />
                Refresh
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                onClick={() => agingRef.current?.preview()}
              >
                <Eye className="h-3.5 w-3.5 mr-1" />
                Preview
              </Button>
              {(showMaster || showCredit) && (
                <Button type="button" size="sm" variant="outline" className="h-8" onClick={clearAging}>
                  <ArrowLeft className="h-3.5 w-3.5 mr-1" />
                  Back to Customers
                </Button>
              )}
            </>
          }
        />
        <AgingOverviewPanel
          ref={agingRef}
          onSelectCustomer={(customerId) => {
            if (showCredit) openLedger(customerId);
          }}
        />
      </PageShell>
    );
  }

  const showDueColumn = showCredit;
  const canEditRow = showMaster && can('customers.edit');
  const canDeleteRow = showMaster && can('customers.delete');
  const showActions = canEditRow || canDeleteRow || showCredit;
  const colSpan = 7 + (showDueColumn ? 1 : 0) + (showActions ? 1 : 0);
  const formDisabled = selectedId ? !can('customers.edit') : !can('customers.create');
  const listBusy = usingBalanceFilter ? filterLoading : listLoading;
  const csvDisabled = (usingBalanceFilter ? filteredCreditList.length : total) === 0;

  const handleRefresh = () => {
    void loadCreditEnrichment();
    if (usingBalanceFilter) {
      const ids = creditPageIds ? creditPageIds.split(',').filter(Boolean) : [];
      void loadFilterPage(ids);
    } else {
      void loadPage(page, searchTerm);
    }
  };

  const handleExportCsv = async () => {
    try {
      if (usingBalanceFilter) {
        const capped = filteredCreditList.slice(0, PREVIEW_CAP);
        const ids = capped.map((r) => r.customerId);
        const master = ids.length ? await api.getCustomersByIds(ids) : { items: [] as unknown[] };
        const byId = new Map(
          ((master.items || []) as CustomerRow[]).map((c) => [c.id, c] as const)
        );
        const source = capped.map((r) => {
          const c = byId.get(r.customerId);
          const aging = agingById[r.customerId];
          return {
            name: c?.name || r.customerName,
            phone: c?.phone || r.phone,
            email: c?.email || '',
            address: c?.address || '',
            notes: c?.notes || '',
            opening: String(c?.openingBalance ?? r.openingBalance ?? 0),
            bills: c?.bills ?? 0,
            spent: c?.spent ?? 0,
            due: r.balance,
            lastSale: c?.lastAt ? formatDate(c.lastAt, 'datetime') : '',
            agingDays: aging ? aging.daysOutstanding : '',
            agingBucket: aging ? aging.bucket : '',
          };
        });
        const cols = [
          { key: 'name', label: 'Name' },
          { key: 'phone', label: 'Phone' },
          { key: 'email', label: 'Email' },
          { key: 'address', label: 'Address' },
          { key: 'notes', label: 'Notes' },
          { key: 'opening', label: 'Opening' },
          { key: 'bills', label: 'Bills' },
          { key: 'spent', label: 'Spent' },
          { key: 'due', label: 'Due' },
          { key: 'lastSale', label: 'Last Sale' },
          { key: 'agingDays', label: 'Aging (days)' },
          { key: 'agingBucket', label: 'Aging Bucket' },
        ];
        const n = downloadCsv(`customers-due-${todayCsvStamp()}.csv`, cols, source);
        if (filteredCreditList.length > capped.length) {
          toast({
            title: 'CSV limited',
            description: `Exported first ${n} of ${filteredCreditList.length}. Narrow search for a full export.`,
          });
        } else {
          toast({ title: 'CSV exported', description: `${n} customer(s)` });
        }
        return;
      }

      const result = await api.getCustomersPage({
        q: searchTerm.trim() || undefined,
        limit: PREVIEW_CAP,
        offset: 0,
      });
      const items = (result.items || []) as CustomerRow[];
      const source = items.map((c) => ({
        name: c.name,
        phone: c.phone,
        email: c.email || '',
        address: c.address || '',
        notes: c.notes || '',
        opening: String(c.openingBalance ?? 0),
        bills: c.bills ?? 0,
        spent: c.spent ?? 0,
        due: balancesById[c.id] ?? 0,
        lastSale: c.lastAt ? formatDate(c.lastAt, 'datetime') : '',
      }));
      const cols = [
        { key: 'name', label: 'Name' },
        { key: 'phone', label: 'Phone' },
        { key: 'email', label: 'Email' },
        { key: 'address', label: 'Address' },
        { key: 'notes', label: 'Notes' },
        { key: 'opening', label: 'Opening' },
        { key: 'bills', label: 'Bills' },
        { key: 'spent', label: 'Spent' },
        ...(showDueColumn ? [{ key: 'due', label: 'Due' }] : []),
        { key: 'lastSale', label: 'Last Sale' },
      ];
      const n = downloadCsv(`customers-${todayCsvStamp()}.csv`, cols, source);
      if ((result.total || 0) > items.length) {
        toast({
          title: 'CSV limited',
          description: `Exported first ${n} of ${result.total}. Narrow search for a full export.`,
        });
      } else {
        toast({ title: 'CSV exported', description: `${n} customer(s)` });
      }
    } catch (error: unknown) {
      toast({
        title: 'Export failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    }
  };

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Customers"
        icon={Users}
        actions={
          <>
            {can('customers.create') && (
              <Button
                type="button"
                size="sm"
                className="h-8 font-bold"
                onClick={openNewCustomer}
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                New
              </Button>
            )}
            {showAging && (
              <Button type="button" size="sm" variant="outline" className="h-8" onClick={openAging}>
                <Hourglass className="h-3.5 w-3.5 mr-1" />
                Aging overview
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              onClick={handleRefresh}
            >
              <RefreshCw className="h-3.5 w-3.5 mr-1" />
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              disabled={csvDisabled}
              onClick={() => void handleExportCsv()}
            >
              <Download className="h-3.5 w-3.5 mr-1" />
              Export CSV
            </Button>
          </>
        }
      />

      {/* Summary + search */}
      <div className="shrink-0 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {usingBalanceFilter ? (
          balanceFilter === 'overdue' ? (
            <>
              <div className="rounded border bg-muted/30 px-3 py-2">
                <p className="text-[10px] uppercase text-muted-foreground">Overdue</p>
                <p className="text-lg font-bold tabular-nums">{filteredCreditList.length}</p>
              </div>
              <div className="rounded border bg-muted/30 px-3 py-2 col-span-2 sm:col-span-3">
                <p className="text-[10px] uppercase text-muted-foreground">Total due</p>
                <p className="text-lg font-bold tabular-nums text-primary">{formatAmount(filterDueTotal)}</p>
              </div>
            </>
          ) : (
            <>
              <div className="rounded border bg-muted/30 px-3 py-2">
                <p className="text-[10px] uppercase text-muted-foreground">With balance</p>
                <p className="text-lg font-bold tabular-nums">{filteredCreditList.length}</p>
              </div>
              <div className="rounded border bg-muted/30 px-3 py-2">
                <p className="text-[10px] uppercase text-muted-foreground">Overdue</p>
                <p className="text-lg font-bold tabular-nums">{filterOverdueCount}</p>
              </div>
              <div className="rounded border bg-muted/30 px-3 py-2 col-span-2">
                <p className="text-[10px] uppercase text-muted-foreground">Total due</p>
                <p className="text-lg font-bold tabular-nums text-primary">{formatAmount(filterDueTotal)}</p>
              </div>
            </>
          )
        ) : (
          <>
            <div className="rounded border bg-muted/30 px-3 py-2">
              <p className="text-[10px] uppercase text-muted-foreground">Customers</p>
              <p className="text-lg font-bold tabular-nums">{summary.total}</p>
            </div>
            <div className="rounded border bg-muted/30 px-3 py-2">
              <p className="text-[10px] uppercase text-muted-foreground">With Sales</p>
              <p className="text-lg font-bold tabular-nums">{summary.withSales}</p>
            </div>
            <div className="rounded border bg-muted/30 px-3 py-2 col-span-2">
              <p className="text-[10px] uppercase text-muted-foreground">Total sales (filtered)</p>
              <p className="text-lg font-bold tabular-nums text-primary">{formatAmount(summary.totalSpent)}</p>
            </div>
          </>
        )}
      </div>

      <div className="shrink-0 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(0);
            }}
            placeholder="Search name, phone, email, address..."
            className="h-9 pl-9"
          />
        </div>
        {showCredit && (
          <div className="flex items-center gap-1 rounded-md border bg-card p-0.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'withBalance', label: 'With balance' },
                { id: 'overdue', label: 'Overdue' },
              ] as const
            ).map((chip) => (
              <Button
                key={chip.id}
                type="button"
                size="sm"
                variant={balanceFilter === chip.id ? 'secondary' : 'ghost'}
                className="h-8 px-2.5 text-xs"
                onClick={() => {
                  setBalanceFilter(chip.id);
                  setPage(0);
                }}
              >
                {chip.label}
              </Button>
            ))}
          </div>
        )}
      </div>

      {listError && (
        <ListErrorBanner
          message={listError}
          onRetry={() => {
            if (usingBalanceFilter) {
              const ids = creditPageIds ? creditPageIds.split(',').filter(Boolean) : [];
              void loadFilterPage(ids);
            } else {
              void loadPage(page, searchTerm);
            }
          }}
        />
      )}

      {/* Dense list */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        {listBusy && <ListLoadingOverlay />}
        <div className="flex shrink-0 items-center justify-between border-b bg-muted/50 px-3 py-1.5">
          <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Customer List
          </span>
          <span className="text-xs text-muted-foreground">
            {listTotal === 0 ? (
              '0'
            ) : (
              <>
                {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, listTotal)} of{' '}
                <b className="text-foreground">{listTotal}</b>
              </>
            )}
          </span>
        </div>
        <div className="app-h-scroll min-h-0 flex-1">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-8 text-xs">Customer Name</TableHead>
                <TableHead className="h-8 text-xs">Phone</TableHead>
                <TableHead className="h-8 text-xs hidden md:table-cell">Email</TableHead>
                <TableHead className="h-8 text-xs hidden lg:table-cell">Address</TableHead>
                <TableHead className="h-8 text-center text-xs">Bills</TableHead>
                <TableHead className="h-8 text-right text-xs">Purchase</TableHead>
                {showDueColumn && <TableHead className="h-8 text-right text-xs">Due</TableHead>}
                <TableHead className="h-8 text-xs hidden sm:table-cell">Last Sale</TableHead>
                {showActions && <TableHead className="h-8 w-[148px] text-xs text-center"> </TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {displayRows.length === 0 && !listBusy ? (
                <ListEmptyRow
                  colSpan={colSpan}
                  message={
                    listError
                      ? 'Could not load customers.'
                      : usingBalanceFilter
                        ? balanceFilter === 'overdue'
                          ? 'No overdue balances.'
                          : 'No customers with credit balance.'
                        : searchTerm.trim()
                          ? 'No customers match search.'
                          : can('customers.create')
                            ? 'No customers yet. Click New to add a customer.'
                            : 'No customers yet.'
                  }
                />
              ) : (
                displayRows.map((customer) => {
                  const due = balancesById[customer.id];
                  const overdue = isOverdue(agingById[customer.id], due);
                  return (
                    <TableRow
                      key={customer.id}
                      onDoubleClick={() => showCredit && openLedger(customer.id)}
                      className={cn(
                        'text-sm',
                        selectedId === customer.id && 'bg-primary/10 hover:bg-primary/15'
                      )}
                    >
                      <TableCell className="py-1.5 font-medium">{customer.name}</TableCell>
                      <TableCell className="py-1.5 font-mono text-xs">{customer.phone}</TableCell>
                      <TableCell className="py-1.5 text-muted-foreground hidden md:table-cell truncate max-w-[140px]">
                        {customer.email || '—'}
                      </TableCell>
                      <TableCell className="py-1.5 text-muted-foreground hidden lg:table-cell truncate max-w-[180px]">
                        {customer.address || '—'}
                      </TableCell>
                      <TableCell className="py-1.5 text-center tabular-nums">
                        {customer.bills ?? 0}
                      </TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatAmount(customer.spent ?? 0)}
                      </TableCell>
                      {showDueColumn && (
                        <TableCell
                          className={cn(
                            'py-1.5 text-right font-bold tabular-nums',
                            overdue && due != null && due > 0 && 'text-destructive',
                            due != null && due < -0.001 &&
                              'text-emerald-700 dark:text-emerald-400',
                            due == null || due === 0 ? 'text-muted-foreground font-normal' : ''
                          )}
                        >
                          {due != null && due !== 0 ? formatAmount(due) : '—'}
                        </TableCell>
                      )}
                      <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell whitespace-nowrap">
                        {customer.lastAt ? formatDate(customer.lastAt, 'datetime') : '—'}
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
                                onClick={() => loadCustomer(customer)}
                                aria-label={`Edit ${customer.name}`}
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
                                onClick={() => askDelete(customer)}
                                aria-label={`Delete ${customer.name}`}
                                title="Delete"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {showCredit && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs"
                                onClick={() => openLedger(customer.id)}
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
        {listTotal > 0 && (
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
                disabled={listBusy || page <= 0}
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
                disabled={listBusy || page >= totalPages - 1}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <HotkeyBar hint="Customers">
        {formOpen && <Hotkey keys="F2" label="Name Focus" />}
        {formOpen && <Hotkey keys="F9" label="Save / Update" />}
        {showCredit && <Hotkey keys="Dbl-click" label="Open account" />}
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
              {selectedId ? `Edit ${selected?.name || 'customer'}` : 'New customer'}
            </DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2.5 pt-2 pb-2">
            <Field label="Customer Name *" className="sm:col-span-2">
              <Input
                ref={nameRef}
                value={form.name}
                onChange={(e) => setField('name', e.target.value)}
                placeholder="Full name / shop name"
                className="h-9"
                disabled={formDisabled}
              />
            </Field>
            <Field label="Phone / Mobile *">
              <Input
                value={form.phone}
                onChange={(e) => setField('phone', e.target.value)}
                placeholder="03XX-XXXXXXX"
                className="h-9"
                disabled={formDisabled}
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                value={form.email}
                onChange={(e) => setField('email', e.target.value)}
                placeholder="optional@email.com"
                className="h-9"
                disabled={formDisabled}
              />
            </Field>
            <Field label="Opening balance (AR)">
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
                      ? 'Locked after invoices / payments / returns'
                      : undefined
                }
              />
            </Field>
            <Field label="Credit limit">
              <Input
                type="number"
                min={0}
                step="0.01"
                value={form.creditLimit}
                onChange={(e) => setField('creditLimit', e.target.value)}
                className="h-9"
                disabled={formDisabled}
                placeholder="0 = no limit"
                title="0 means no credit limit"
              />
            </Field>
            <Field label="Address" className="sm:col-span-2">
              <Input
                value={form.address}
                onChange={(e) => setField('address', e.target.value)}
                placeholder="Street, area, city"
                className="h-9"
                maxLength={120}
                disabled={formDisabled}
              />
            </Field>
            <Field label="Notes" className="sm:col-span-2">
              <Input
                value={form.notes}
                onChange={(e) => setField('notes', e.target.value)}
                placeholder="Optional"
                className="h-9"
                disabled={formDisabled}
              />
            </Field>
          </div>
          <DialogFooter className="gap-2">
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

      <AlertDialog open={deleteOpen} onOpenChange={onDeleteOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete customer?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <span className="font-medium text-foreground">{deleteTarget?.name}</span> (
              {deleteTarget?.phone})? Blocked if invoices, returns, payments, quotations, or open due
              exist — clear credit first.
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
