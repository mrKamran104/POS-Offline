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
import { Save, Trash2, Eraser, Search, Loader2, PackagePlus } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { Supplier } from '@/types/pos';
import { cn } from '@/lib/utils';

type FormState = {
  name: string;
  phone: string;
  email: string;
  company: string;
  address: string;
  notes: string;
};

const EMPTY: FormState = {
  name: '',
  phone: '',
  email: '',
  company: '',
  address: '',
  notes: '',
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
  const { suppliers, purchases, addSupplier, updateSupplier, deleteSupplier } = usePOS();
  const { can } = usePermissions();
  const { formatMoney, formatDate } = useShopLocale();
  const { toast } = useToast();

  const [form, setForm] = useState<FormState>(EMPTY);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const selected = selectedId ? suppliers.find((s) => s.id === selectedId) : null;

  const statsMap = useMemo(() => {
    const map = new Map<string, { bills: number; amount: number; lastAt?: string }>();
    for (const p of purchases) {
      if (!p.supplierId) continue;
      const prev = map.get(p.supplierId) || { bills: 0, amount: 0 };
      const lastAt =
        !prev.lastAt || new Date(p.createdAt) > new Date(prev.lastAt) ? p.createdAt : prev.lastAt;
      map.set(p.supplierId, {
        bills: prev.bills + 1,
        amount: prev.amount + p.total,
        lastAt,
      });
    }
    return map;
  }, [purchases]);

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return suppliers
      .filter(
        (s) =>
          !term ||
          s.name.toLowerCase().includes(term) ||
          s.phone.includes(term) ||
          (s.company || '').toLowerCase().includes(term) ||
          (s.email || '').toLowerCase().includes(term)
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [suppliers, searchTerm]);

  useEffect(() => {
    if (selectedId && !suppliers.some((s) => s.id === selectedId)) {
      setSelectedId(null);
      setForm(EMPTY);
    }
  }, [suppliers, selectedId]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleClear = () => {
    setSelectedId(null);
    setForm(EMPTY);
    setTimeout(() => nameRef.current?.focus(), 40);
  };

  const load = (s: Supplier) => {
    setSelectedId(s.id);
    setForm({
      name: s.name,
      phone: s.phone,
      email: s.email || '',
      company: s.company || '',
      address: s.address || '',
      notes: s.notes || '',
    });
  };

  const handleSave = async () => {
    if (!form.name.trim() || !form.phone.trim()) {
      toast({ title: 'Supplier name and phone required', variant: 'destructive' });
      return;
    }
    if (!can(selectedId ? 'suppliers.edit' : 'suppliers.create')) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      return;
    }

    const payload = {
      name: form.name.trim(),
      phone: form.phone.trim(),
      email: form.email.trim() || undefined,
      company: form.company.trim(),
      address: form.address.trim() || undefined,
      notes: form.notes.trim() || undefined,
    };

    setSaving(true);
    try {
      if (selectedId) {
        await updateSupplier(selectedId, payload);
        toast({ title: 'Supplier updated' });
      } else {
        await addSupplier(payload);
        toast({ title: 'Supplier saved' });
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
    if (!selectedId || !can('suppliers.delete')) return;
    try {
      await deleteSupplier(selectedId);
      toast({ title: 'Supplier deleted' });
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
  }, [confirmDelete, form, selectedId, saving]);

  return (
    <PageShell className="flex flex-col gap-2 !p-2 md:!p-3 !pb-0 min-h-0">
      <div className="flex flex-col gap-2 border-b pb-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg md:text-xl font-bold leading-tight">Supplier Definition</h1>
          <p className="text-[11px] text-muted-foreground">Supplier Master · Purchase parties</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(can('suppliers.create') || can('suppliers.edit')) && (
            <Button type="button" size="sm" className="h-8 font-bold" disabled={saving} onClick={() => void handleSave()}>
              {saving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1" />}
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
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => navigate('/purchases')}>
            <PackagePlus className="h-3.5 w-3.5 mr-1" />
            Purchase
          </Button>
        </div>
      </div>

      <div className="rounded-md border bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-semibold uppercase text-muted-foreground">
          {selectedId ? `Editing: ${selected?.name}` : 'New Supplier Entry'}
          {selectedId && (
            <Badge variant="secondary" className="ml-2 normal-case font-normal">
              Edit Mode
            </Badge>
          )}
        </div>
        <div className="p-3 grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-2.5">
          <Field label="Supplier Name *" className="col-span-2">
            <Input ref={nameRef} value={form.name} onChange={(e) => setField('name', e.target.value)} className="h-9" />
          </Field>
          <Field label="Phone *">
            <Input value={form.phone} onChange={(e) => setField('phone', e.target.value)} className="h-9" />
          </Field>
          <Field label="Company / Brand">
            <Input value={form.company} onChange={(e) => setField('company', e.target.value)} className="h-9" />
          </Field>
          <Field label="Email">
            <Input value={form.email} onChange={(e) => setField('email', e.target.value)} className="h-9" />
          </Field>
          <Field label="Address" className="col-span-2 md:col-span-3">
            <Input value={form.address} onChange={(e) => setField('address', e.target.value)} className="h-9" />
          </Field>
          <Field label="Remarks" className="col-span-2 md:col-span-4">
            <Textarea
              value={form.notes}
              onChange={(e) => setField('notes', e.target.value)}
              rows={2}
              className="min-h-[56px] resize-none"
            />
          </Field>
        </div>
      </div>

      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search supplier, phone, company..."
          className="h-9 pl-9"
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col rounded-md border overflow-hidden bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
          Supplier List · {filtered.length}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-8 text-xs">Supplier</TableHead>
                <TableHead className="h-8 text-xs">Phone</TableHead>
                <TableHead className="h-8 text-xs hidden md:table-cell">Company</TableHead>
                <TableHead className="h-8 text-center text-xs">Purchases</TableHead>
                <TableHead className="h-8 text-right text-xs">Amount</TableHead>
                <TableHead className="h-8 text-xs hidden sm:table-cell">Last</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-sm text-muted-foreground">
                    No suppliers yet. Save a supplier above.
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((s) => {
                  const st = statsMap.get(s.id);
                  return (
                    <TableRow
                      key={s.id}
                      onClick={() => load(s)}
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
                      <TableCell className="py-1.5 text-center tabular-nums">{st?.bills ?? 0}</TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatMoney(st?.amount ?? 0)}
                      </TableCell>
                      <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell">
                        {st?.lastAt ? formatDate(st.lastAt, 'short') : '—'}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <HotkeyBar hint="Supplier Master">
        <Hotkey keys="F2" label="Name Focus" />
        <Hotkey keys="F8" label="Clear" />
        <Hotkey keys="F9" label="Save / Update" />
        <Hotkey keys="Click" label="Load supplier" />
      </HotkeyBar>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete supplier?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{selected?.name}</strong>? Past purchase bills will remain.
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
