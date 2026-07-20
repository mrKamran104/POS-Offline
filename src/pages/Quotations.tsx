import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
import { Search, Save, Trash2, Loader2, FileText, ArrowRightLeft, Minus, Plus, FilePenLine } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { computeBillTax } from '@/lib/tax';
import { mergePrintTemplate } from '@/lib/print/types';
import type { Product, Quotation, QuotationItem } from '@/types/pos';

type Line = QuotationItem & { key: string };

function newKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function Quotations() {
  const navigate = useNavigate();
  useEnsurePOSData('customers');
  const { customers, mergeProducts, refreshData } = usePOS();
  const { can } = usePermissions();
  const { formatMoney, formatDate } = useShopLocale();
  const { settings } = usePrintAssets();
  const { toast } = useToast();
  const searchRef = useRef<HTMLInputElement>(null);

  const [list, setList] = useState<Quotation[]>([]);
  const [loading, setLoading] = useState(true);
  const [customerId, setCustomerId] = useState('');
  const [walkInName, setWalkInName] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState('0');
  const [searchTerm, setSearchTerm] = useState('');
  const [productMatches, setProductMatches] = useState<Product[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Quotation | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setList(await api.getQuotations());
    } catch (error: unknown) {
      toast({
        title: 'Failed to load quotations',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const customerName =
    customers.find((c) => c.id === customerId)?.name || walkInName.trim() || 'Walk-in';
  const subtotal = useMemo(() => lines.reduce((s, l) => s + l.total, 0), [lines]);
  const discountNum = Math.max(0, parseFloat(discount) || 0);
  const taxTpl = mergePrintTemplate(settings?.templateConfig);
  const billTax = computeBillTax({
    subtotal,
    discount: discountNum,
    taxEnabled: taxTpl.taxEnabled,
    taxRatePercent: taxTpl.taxRatePercent,
  });
  const taxAmount = billTax.tax;
  const total = billTax.total;
  const taxLabel = taxTpl.taxLabel || 'VAT';

  useEffect(() => {
    const term = searchTerm.trim();
    if (!term) {
      setProductMatches([]);
      setMatchesLoading(false);
      return;
    }
    const reqId = ++requestIdRef.current;
    setMatchesLoading(true);
    const handle = window.setTimeout(async () => {
      try {
        const page = await api.getProductsPage({ q: term, limit: 10 });
        if (reqId !== requestIdRef.current) return;
        const items = page.items as Product[];
        setProductMatches(items);
        mergeProducts(items);
      } catch {
        if (reqId === requestIdRef.current) setProductMatches([]);
      } finally {
        if (reqId === requestIdRef.current) setMatchesLoading(false);
      }
    }, 220);
    return () => window.clearTimeout(handle);
  }, [searchTerm, mergeProducts]);

  const addProduct = (product: Product, qty = 1) => {
    setLines((prev) => {
      const existing = prev.find((l) => l.productId === product.id);
      if (existing) {
        return prev.map((l) =>
          l.key === existing.key
            ? {
                ...l,
                quantity: l.quantity + qty,
                total: (l.quantity + qty) * l.sellingPrice,
              }
            : l
        );
      }
      return [
        ...prev,
        {
          key: newKey(),
          productId: product.id,
          productName: product.name,
          quantity: qty,
          sellingPrice: product.sellingPrice,
          costPrice: product.costPrice,
          total: qty * product.sellingPrice,
        },
      ];
    });
    setSearchTerm('');
    setTimeout(() => searchRef.current?.focus(), 40);
  };

  const updateLine = (key: string, patch: Partial<Line>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        next.total = next.quantity * next.sellingPrice;
        return next;
      })
    );
  };

  const clearForm = () => {
    setCustomerId('');
    setWalkInName('');
    setLines([]);
    setDiscount('0');
    setNotes('');
    setSearchTerm('');
  };

  const handleSave = async () => {
    if (!can('quotations.create')) return;
    if (lines.length === 0) {
      toast({ title: 'Add at least one item', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const items: QuotationItem[] = lines.map(
        ({ productId, productName, quantity, sellingPrice, costPrice, total: lineTotal }) => ({
          productId,
          productName,
          quantity,
          sellingPrice,
          costPrice,
          total: lineTotal,
        })
      );
      await api.createQuotation({
        customerId: customerId || undefined,
        customerName,
        items,
        subtotal,
        discount: discountNum,
        total,
        notes: notes.trim() || undefined,
      });
      toast({ title: 'Quotation saved' });
      clearForm();
      await load();
    } catch (error: unknown) {
      toast({
        title: 'Save failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConvert = async (id: string) => {
    if (!can('quotations.convert')) return;
    setConvertingId(id);
    try {
      const result = await api.convertQuotation(id);
      toast({
        title: 'Converted to sale',
        description: result?.invoice?.invoiceNumber
          ? `Invoice ${result.invoice.invoiceNumber}`
          : undefined,
      });
      await Promise.all([load(), refreshData()]);
      navigate('/invoices');
    } catch (error: unknown) {
      toast({
        title: 'Convert failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setConvertingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !can('quotations.delete')) return;
    try {
      await api.deleteQuotation(deleteTarget.id);
      toast({ title: 'Quotation deleted' });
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
      if (deleteTarget) return;
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
      if (e.key === 'F9') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleteTarget, lines, saving]);

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Quotations"
        icon={FilePenLine}
        subtitle="Estimate · Convert to sale"
        actions={
          can('quotations.create') ? (
            <Button
              type="button"
              size="sm"
              className="h-8 font-bold"
              disabled={saving || lines.length === 0}
              onClick={() => void handleSave()}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1" />}
              Save Quote
            </Button>
          ) : undefined
        }
      />

      <div className="shrink-0 rounded-md border bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-semibold uppercase text-muted-foreground flex items-center gap-2">
          <FileText className="h-3.5 w-3.5" />
          Build Quote
          {lines.length > 0 && (
            <Badge variant="secondary" className="normal-case font-normal">
              {lines.length} lines · {formatMoney(total)}
            </Badge>
          )}
        </div>
        <div className="p-3 grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Customer</Label>
            <Select
              value={customerId || '__walkin__'}
              onValueChange={(v) => setCustomerId(v === '__walkin__' ? '' : v)}
            >
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__walkin__">Walk-in</SelectItem>
                {customers.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {!customerId && (
            <div className="flex flex-col gap-1">
              <Label className="text-xs font-semibold">Name</Label>
              <Input value={walkInName} onChange={(e) => setWalkInName(e.target.value)} className="h-9" />
            </div>
          )}
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Discount</Label>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              className="h-9"
              disabled={!can('discount.apply')}
            />
          </div>
          <div className="flex flex-col gap-1 col-span-2 relative">
            <Label className="text-xs font-semibold">Add item</Label>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchRef}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Scan / search…"
                className="h-9 pl-9"
              />
              {matchesLoading && (
                <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
              )}
            </div>
            {searchTerm.trim() && productMatches.length > 0 && (
              <div className="absolute z-20 left-0 right-0 top-full mt-1 rounded-md border bg-popover shadow-md max-h-48 overflow-auto">
                {productMatches.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="w-full text-left px-3 py-2 text-sm hover:bg-muted border-b last:border-0"
                    onClick={() => addProduct(p, 1)}
                  >
                    <span className="font-medium">{p.name}</span>
                    <span className="text-xs text-muted-foreground ml-2">
                      {formatMoney(p.sellingPrice)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        {lines.length > 0 && (
          <div className="border-t overflow-auto max-h-48">
            <Table>
              <TableBody>
                {lines.map((line) => (
                  <TableRow key={line.key} className="text-sm">
                    <TableCell className="py-1 font-medium">{line.productName}</TableCell>
                    <TableCell className="py-1 w-28">
                      <div className="flex items-center gap-0.5 justify-center">
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          className="h-6 w-6"
                          onClick={() => updateLine(line.key, { quantity: Math.max(1, line.quantity - 1) })}
                        >
                          <Minus className="h-3 w-3" />
                        </Button>
                        <span className="w-8 text-center tabular-nums text-xs">{line.quantity}</span>
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          className="h-6 w-6"
                          onClick={() => updateLine(line.key, { quantity: line.quantity + 1 })}
                        >
                          <Plus className="h-3 w-3" />
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell className="py-1 text-right tabular-nums w-24">
                      {formatMoney(line.total)}
                    </TableCell>
                    <TableCell className="py-1 w-8">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 text-destructive"
                        onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {lines.length > 0 && (
          <div className="border-t px-3 py-2 flex flex-wrap justify-end gap-x-6 gap-y-1 text-sm">
            <div className="flex gap-2">
              <span className="text-muted-foreground">Subtotal</span>
              <span className="font-semibold tabular-nums">{formatMoney(subtotal)}</span>
            </div>
            {discountNum > 0 && (
              <div className="flex gap-2">
                <span className="text-muted-foreground">Discount</span>
                <span className="font-semibold tabular-nums">-{formatMoney(discountNum)}</span>
              </div>
            )}
            {taxAmount > 0 && (
              <div className="flex gap-2">
                <span className="text-muted-foreground">
                  {taxLabel} ({taxTpl.taxRatePercent}%)
                </span>
                <span className="font-semibold tabular-nums">{formatMoney(taxAmount)}</span>
              </div>
            )}
            <div className="flex gap-2">
              <span className="font-medium">Total</span>
              <span className="font-bold tabular-nums">{formatMoney(total)}</span>
            </div>
          </div>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
          Saved Quotes · {list.length}
        </div>
        <div className="app-h-scroll min-h-0 flex-1">
          {loading ? (
            <div className="flex h-24 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Quote #</TableHead>
                  <TableHead className="h-8 text-xs">Customer</TableHead>
                  <TableHead className="h-8 text-xs text-right">Total</TableHead>
                  <TableHead className="h-8 text-xs">Status</TableHead>
                  <TableHead className="h-8 text-xs hidden sm:table-cell">Date</TableHead>
                  <TableHead className="h-8 w-24" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-20 text-center text-sm text-muted-foreground">
                      No quotations yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  list.map((q) => (
                    <TableRow key={q.id} className="text-sm">
                      <TableCell className="py-1.5 font-mono text-xs">{q.quotationNumber}</TableCell>
                      <TableCell className="py-1.5">{q.customerName}</TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatMoney(q.total)}
                      </TableCell>
                      <TableCell className="py-1.5">
                        <Badge
                          variant={q.status === 'converted' ? 'secondary' : 'outline'}
                          className="h-5 text-[10px] capitalize"
                        >
                          {q.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell">
                        {formatDate(q.createdAt, 'short')}
                      </TableCell>
                      <TableCell className="py-1.5">
                        <div className="flex gap-0.5 justify-end">
                          {q.status !== 'converted' && can('quotations.convert') && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              title="Convert to sale"
                              disabled={convertingId === q.id}
                              onClick={() => void handleConvert(q.id)}
                            >
                              {convertingId === q.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <ArrowRightLeft className="h-3.5 w-3.5" />
                              )}
                            </Button>
                          )}
                          {can('quotations.delete') && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-destructive"
                              onClick={() => setDeleteTarget(q)}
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
          )}
        </div>
      </div>

      <HotkeyBar hint="Quotations">
        <Hotkey keys="F2" label="Item Search" />
        <Hotkey keys="F9" label="Save Quote" />
        <Hotkey keys="Enter" label="Add Item" />
      </HotkeyBar>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete quotation?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{deleteTarget?.quotationNumber}</strong>?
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
