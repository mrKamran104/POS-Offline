import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import { usePermissions } from '@/hooks/usePermissions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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
  ShoppingCart,
  Wallet,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { Customer } from '@/types/pos';
import { cn } from '@/lib/utils';

type FormState = {
  name: string;
  phone: string;
  email: string;
  address: string;
};

const EMPTY_FORM: FormState = {
  name: '',
  phone: '',
  email: '',
  address: '',
};

function customerToForm(c: Customer): FormState {
  return {
    name: c.name,
    phone: c.phone,
    email: c.email || '',
    address: c.address || '',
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

export default function Customers() {
  const navigate = useNavigate();
  const { customers, invoices, addCustomer, updateCustomer, deleteCustomer } = usePOS();
  const { can } = usePermissions();
  const { formatMoney, formatDate } = useShopLocale();
  const { toast } = useToast();

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const selected = selectedId ? customers.find((c) => c.id === selectedId) : null;

  const customerStats = useMemo(() => {
    const map = new Map<string, { bills: number; spent: number; lastAt?: string }>();
    for (const inv of invoices) {
      if (!inv.customerId) continue;
      const prev = map.get(inv.customerId) || { bills: 0, spent: 0 };
      const lastAt =
        !prev.lastAt || new Date(inv.createdAt) > new Date(prev.lastAt)
          ? inv.createdAt
          : prev.lastAt;
      map.set(inv.customerId, {
        bills: prev.bills + 1,
        spent: prev.spent + inv.total,
        lastAt,
      });
    }
    return map;
  }, [invoices]);

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return customers
      .filter(
        (c) =>
          !term ||
          c.name.toLowerCase().includes(term) ||
          c.phone.includes(term) ||
          (c.email || '').toLowerCase().includes(term) ||
          (c.address || '').toLowerCase().includes(term)
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [customers, searchTerm]);

  const summary = useMemo(() => {
    let withSales = 0;
    let totalSpent = 0;
    for (const c of filtered) {
      const s = customerStats.get(c.id);
      if (s && s.bills > 0) {
        withSales += 1;
        totalSpent += s.spent;
      }
    }
    return { total: filtered.length, withSales, totalSpent };
  }, [filtered, customerStats]);

  useEffect(() => {
    if (selectedId && !customers.some((c) => c.id === selectedId)) {
      setSelectedId(null);
      setForm(EMPTY_FORM);
    }
  }, [customers, selectedId]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleClear = () => {
    setSelectedId(null);
    setForm(EMPTY_FORM);
    setTimeout(() => nameRef.current?.focus(), 50);
  };

  const loadCustomer = (customer: Customer) => {
    setSelectedId(customer.id);
    setForm(customerToForm(customer));
  };

  const handleSave = async () => {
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
    };

    setSaving(true);
    try {
      if (selectedId) {
        await updateCustomer(selectedId, payload);
        toast({ title: 'Customer updated', description: name });
      } else {
        await addCustomer(payload);
        toast({ title: 'Customer saved', description: name });
        handleClear();
      }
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
    if (!selectedId || !can('customers.delete')) return;
    try {
      const name = selected?.name || 'Customer';
      await deleteCustomer(selectedId);
      toast({ title: 'Customer deleted', description: name });
      handleClear();
    } catch (error: unknown) {
      toast({
        title: 'Delete failed',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setConfirmDelete(false);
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
  }, [confirmDelete, form, selectedId]);

  return (
    <PageShell className="flex flex-col gap-2 !p-2 md:!p-3 !pb-0 min-h-0">
      {/* Header */}
      <div className="flex flex-col gap-2 border-b pb-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg md:text-xl font-bold leading-tight">Customer Definition</h1>
          <p className="text-[11px] text-muted-foreground">
            Customer Master · Contact · Purchase history
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(can('customers.create') || can('customers.edit')) && (
            <Button type="button" size="sm" className="h-8 font-bold" onClick={() => void handleSave()} disabled={saving}>
              {saving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1" />}
              {selectedId ? 'Update' : 'Save'}
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={handleClear}>
            <Eraser className="h-3.5 w-3.5 mr-1" />
            Clear
          </Button>
          {can('customers.delete') && (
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
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8"
            onClick={() => navigate('/pos')}
          >
            <ShoppingCart className="h-3.5 w-3.5 mr-1" />
            Sale
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8"
            onClick={() => navigate('/credit')}
          >
            <Wallet className="h-3.5 w-3.5 mr-1" />
            Credit
          </Button>
        </div>
      </div>

      {/* Entry form */}
      <div className="rounded-md border bg-card shadow-sm">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {selectedId ? `Editing: ${selected?.name || ''}` : 'New Customer Entry'}
          {selectedId && (
            <Badge variant="secondary" className="ml-2 normal-case font-normal">
              Edit Mode
            </Badge>
          )}
        </div>
        <div className="p-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-2.5">
            <Field label="Customer Name *" className="col-span-2">
              <Input
                ref={nameRef}
                value={form.name}
                onChange={(e) => setField('name', e.target.value)}
                placeholder="Full name / shop name"
                className="h-9"
              />
            </Field>
            <Field label="Phone / Mobile *">
              <Input
                value={form.phone}
                onChange={(e) => setField('phone', e.target.value)}
                placeholder="03XX-XXXXXXX"
                className="h-9"
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                value={form.email}
                onChange={(e) => setField('email', e.target.value)}
                placeholder="optional@email.com"
                className="h-9"
              />
            </Field>
            <Field label="Address" className="col-span-2 md:col-span-4">
              <Textarea
                value={form.address}
                onChange={(e) => setField('address', e.target.value)}
                placeholder="Street, area, city"
                rows={2}
                className="min-h-[60px] resize-none"
              />
            </Field>
          </div>
        </div>
      </div>

      {/* Summary + search */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Customers</p>
          <p className="text-lg font-bold tabular-nums">{summary.total}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">With Sales</p>
          <p className="text-lg font-bold tabular-nums">{summary.withSales}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2 col-span-2">
          <p className="text-[10px] uppercase text-muted-foreground">Total Purchase (filtered)</p>
          <p className="text-lg font-bold tabular-nums text-primary">{formatMoney(summary.totalSpent)}</p>
        </div>
      </div>

      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search name, phone, email, address..."
          className="h-9 pl-9"
        />
      </div>

      {/* Dense list */}
      <div className="flex min-h-0 flex-1 flex-col rounded-md border bg-card overflow-hidden">
        <div className="flex items-center justify-between border-b bg-muted/50 px-3 py-1.5">
          <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Customer List
          </span>
          <span className="text-xs text-muted-foreground">
            Showing <b className="text-foreground">{filtered.length}</b> / {customers.length}
          </span>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-8 text-xs">Customer Name</TableHead>
                <TableHead className="h-8 text-xs">Phone</TableHead>
                <TableHead className="h-8 text-xs hidden md:table-cell">Email</TableHead>
                <TableHead className="h-8 text-xs hidden lg:table-cell">Address</TableHead>
                <TableHead className="h-8 text-center text-xs">Bills</TableHead>
                <TableHead className="h-8 text-right text-xs">Purchase</TableHead>
                <TableHead className="h-8 text-xs hidden sm:table-cell">Last Sale</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-28 text-center text-sm text-muted-foreground">
                    {customers.length === 0
                      ? 'No customers yet. Fill form above and press Save.'
                      : 'No customers match search.'}
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((customer) => {
                  const stats = customerStats.get(customer.id);
                  return (
                    <TableRow
                      key={customer.id}
                      onClick={() => loadCustomer(customer)}
                      className={cn(
                        'cursor-pointer text-sm',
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
                        {stats?.bills ?? 0}
                      </TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatMoney(stats?.spent ?? 0)}
                      </TableCell>
                      <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell whitespace-nowrap">
                        {stats?.lastAt ? formatDate(stats.lastAt, 'short') : '—'}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <HotkeyBar hint="Customer Master">
        <Hotkey keys="F2" label="Name Focus" />
        <Hotkey keys="F8" label="Clear" />
        <Hotkey keys="F9" label="Save / Update" />
        <Hotkey keys="Click" label="Load customer" />
      </HotkeyBar>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete customer?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <span className="font-medium text-foreground">{selected?.name}</span> (
              {selected?.phone}) from Customer Master? Past invoices will remain.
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
