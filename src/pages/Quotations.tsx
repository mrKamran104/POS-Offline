import { getErrorMessage } from '@/lib/errors';
import { applyQtyAdjustKey } from '@/lib/qtyKeyboard';
import {
  parseDecimalTyping,
  roundDecimal,
  sanitizeDecimalTyping,
} from '@/lib/decimalTyping';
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
import { AppSelect } from '@/components/AppSelect';
import { dialogSelectOutsideGuard } from '@/lib/dialogSelectGuard';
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
  Search,
  Save,
  Trash2,
  Loader2,
  FileText,
  ArrowRightLeft,
  FilePenLine,
  Eye,
  Pencil,
  Ban,
  Eraser,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { SectionPanel } from '@/components/SectionPanel';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { computeBillTax } from '@/lib/tax';
import { resolveDiscountAmount, discountAmountToInput, discountLabel, discountPercentOfSubtotal } from '@/lib/discount';
import { mergePrintTemplate } from '@/lib/print/types';
import { renderJsreportHtml, simpleA4ToJsreport } from '@/lib/reportJsreport';
import {
  formatProductStockLabel,
  formatSaleQtyLabel,
  resolvePackQty,
  stripPriceToTabletPrice,
  type SaleUnit,
} from '@/lib/looseStock';
import { posSaleUnitToggleLabel, formatPosSaleQtyLabel, isPharmacyPos } from '@/lib/posPharmacy';
import { defaultSaleUnit } from '@/lib/posLooseCart';
import type { Product, Quotation, QuotationItem, PaymentMethod } from '@/types/pos';
import { cn } from '@/lib/utils';
import { PAYMENT_METHOD_OPTIONS } from '@/lib/paymentSplit';
import { reportShopChrome } from '@/lib/reportColumns';

type Line = QuotationItem & { key: string; unit?: string; pack?: number | null };

const PAGE_SIZE = 50;

function newKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function unitPrice(stripPrice: number, saleUnit: SaleUnit, pack: number | null | undefined) {
  if (pack && pack > 1 && saleUnit === 'loose') {
    return stripPriceToTabletPrice(stripPrice, pack);
  }
  return stripPrice;
}

export default function Quotations() {
  const navigate = useNavigate();
  useEnsurePOSData('customers');
  const { customers, mergeProducts, refreshData } = usePOS();
  const { can } = usePermissions();
  const canOverrideRate = can('discount.apply');
  const { formatMoney, formatDate, currency, discountMode, enableCustomers, timezone, shopType } = useShopLocale();
  const pharmacyUx = isPharmacyPos(shopType);
  const unitToggleLabel = posSaleUnitToggleLabel;
  const stripUnitWord = 'Pack';
  const looseUnitWord = 'Loose';
  const { dayClosed } = useDayClosedStatus();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();
  const searchRef = useRef<HTMLInputElement>(null);

  const [list, setList] = useState<Quotation[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [listSearch, setListSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingNumber, setEditingNumber] = useState<string | null>(null);
  const [customerId, setCustomerId] = useState('');
  const [walkInName, setWalkInName] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState('0');
  const [lineDecDraft, setLineDecDraft] = useState<Record<string, string>>({});
  const [searchTerm, setSearchTerm] = useState('');
  const [productMatches, setProductMatches] = useState<Product[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Quotation | null>(null);
  const [convertTarget, setConvertTarget] = useState<Quotation | null>(null);
  const [convertPay, setConvertPay] = useState<PaymentMethod>('cash');
  const [converting, setConverting] = useState(false);
  const [selectedQuote, setSelectedQuote] = useState<Quotation | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewTitle, setPreviewTitle] = useState('Quotation');
  const requestIdRef = useRef(0);
  const listRequestIdRef = useRef(0);
  const savingRef = useRef(false);
  const convertingRef = useRef(false);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);

  const loadPage = useCallback(
    async (nextPage: number, q: string) => {
      const reqId = ++listRequestIdRef.current;
      setLoading(true);
      try {
        const result = await api.getQuotationsPage({
          q: q.trim() || undefined,
          limit: PAGE_SIZE,
          offset: nextPage * PAGE_SIZE,
        });
        if (reqId !== listRequestIdRef.current) return;
        const items = (result.items || []) as Quotation[];
        const nextTotal = Number(result.total) || 0;
        const maxPage = Math.max(0, Math.ceil(nextTotal / PAGE_SIZE) - 1);
        if (nextPage > maxPage && nextTotal > 0) {
          setPage(maxPage);
          return;
        }
        setList(items);
        setTotal(nextTotal);
      } catch (error: unknown) {
        if (reqId !== listRequestIdRef.current) return;
        setList([]);
        setTotal(0);
        toast({
          title: 'Failed to load quotations',
          description: getErrorMessage(error),
          variant: 'destructive',
        });
      } finally {
        if (reqId === listRequestIdRef.current) setLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    setPage(0);
  }, [listSearch]);

  useEffect(() => {
    const delay = listSearch.trim() ? 250 : 0;
    const handle = window.setTimeout(() => {
      void loadPage(page, listSearch);
    }, delay);
    return () => window.clearTimeout(handle);
  }, [page, listSearch, loadPage]);

  useEffect(() => {
    if (!enableCustomers) setCustomerId('');
  }, [enableCustomers]);

  const customerName =
    customers.find((c) => c.id === customerId)?.name || walkInName.trim() || 'Walk-in';
  const subtotal = useMemo(() => lines.reduce((s, l) => s + l.total, 0), [lines]);
  const discountInput = Math.max(0, parseFloat(discount) || 0);
  const discountNum = resolveDiscountAmount(subtotal, discountInput, discountMode);
  const taxTpl = mergePrintTemplate(settings?.templateConfig);
  const billTax = computeBillTax({
    subtotal,
    discount: discountNum,
    taxEnabled: taxTpl.taxEnabled,
    taxRatePercent: taxTpl.taxRatePercent,
  });
  const taxAmount = billTax.tax;
  const billTotal = billTax.total;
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
    // Pack items default to loose (piece) sale — same as POS.
    const pack = resolvePackQty(product);
    const saleUnit: SaleUnit = defaultSaleUnit(product);
    const stripCatalog = product.sellingPrice;
    const price = unitPrice(stripCatalog, saleUnit, pack);
    const costBase = product.costPrice || 0;
    const cost = pack && pack > 1 && saleUnit === 'loose' ? costBase / pack : costBase;

    setLines((prev) => {
      const existing = prev.find(
        (l) => l.productId === product.id && (l.saleUnit || defaultSaleUnit(product)) === saleUnit
      );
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
          sellingPrice: price,
          costPrice: cost,
          total: qty * price,
          saleUnit,
          unitsPerPack: pack && pack > 1 ? pack : undefined,
          unit: product.unit,
          pack,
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
        next.total = Number.isFinite(next.sellingPrice)
          ? next.quantity * next.sellingPrice
          : 0;
        return next;
      })
    );
  };

  const toggleSaleUnit = (line: Line) => {
    const pack = line.pack || line.unitsPerPack || null;
    if (!pack || pack <= 1) return;
    const from = (line.saleUnit || 'loose') as SaleUnit;
    const to: SaleUnit = from === 'strip' ? 'loose' : 'strip';
    const stripPrice = from === 'loose' ? line.sellingPrice * pack : line.sellingPrice;
    const newPrice = unitPrice(stripPrice, to, pack);
    const tablets = from === 'strip' ? line.quantity * pack : line.quantity;
    const stripCost = from === 'loose' ? (line.costPrice || 0) * pack : line.costPrice || 0;
    const newCost = to === 'loose' ? stripCost / pack : stripCost;

    if (to === 'loose') {
      updateLine(line.key, {
        saleUnit: to,
        sellingPrice: newPrice,
        quantity: Math.max(1, tablets),
        costPrice: newCost,
      });
      return;
    }

    // loose → strip: keep remainder tabs as a separate loose line (never drop)
    const strips = Math.floor(tablets / pack);
    const rem = tablets % pack;
    if (strips <= 0) {
      toast({ title: 'Need a full strip worth of tablets to switch', variant: 'destructive' });
      return;
    }
    updateLine(line.key, {
      saleUnit: 'strip',
      sellingPrice: newPrice,
      quantity: strips,
      costPrice: newCost,
    });
    if (rem > 0) {
      const tabPrice = unitPrice(stripPrice, 'loose', pack);
      const tabCost = stripCost / pack;
      setLines((prev) => [
        ...prev,
        {
          key: newKey(),
          productId: line.productId,
          productName: line.productName,
          quantity: rem,
          sellingPrice: tabPrice,
          costPrice: tabCost,
          total: rem * tabPrice,
          saleUnit: 'loose' as SaleUnit,
          pack,
          unitsPerPack: pack,
        },
      ]);
    }
  };

  const clearForm = () => {
    setEditingId(null);
    setEditingNumber(null);
    setCustomerId('');
    setWalkInName('');
    setLines([]);
    setDiscount('0');
    setNotes('');
    setSearchTerm('');
  };

  const loadQuoteIntoForm = (q: Quotation) => {
    if (q.status === 'converted' || q.status === 'cancelled') {
      toast({ title: 'Only open quotes can be edited', variant: 'destructive' });
      return;
    }
    setEditingId(q.id);
    setEditingNumber(q.quotationNumber);
    if (enableCustomers) {
      setCustomerId(q.customerId || '');
      setWalkInName(q.customerId ? '' : q.customerName === 'Walk-in' ? '' : q.customerName);
    } else {
      setCustomerId('');
      setWalkInName(
        q.customerName && q.customerName !== 'Walk-in' ? q.customerName : ''
      );
    }
    const quoteSub = (q.items || []).reduce((s, i) => s + (Number(i.total) || 0), 0);
    setDiscount(discountAmountToInput(q.discount || 0, quoteSub, discountMode) || '0');
    setNotes(q.notes || '');
    setLines(
      q.items.map((item) => ({
        key: newKey(),
        ...item,
        saleUnit: item.saleUnit || (Number(item.unitsPerPack) > 1 ? 'loose' : 'strip'),
        pack: item.unitsPerPack || null,
      }))
    );
    setSelectedQuote(q);
    setTimeout(() => searchRef.current?.focus(), 40);
  };

  const buildItemsPayload = (): QuotationItem[] =>
    lines.map(
      ({
        productId,
        productName,
        quantity,
        sellingPrice,
        costPrice,
        total: lineTotal,
        saleUnit,
        unitsPerPack,
      }) => ({
        productId,
        productName,
        quantity,
        sellingPrice,
        costPrice,
        total: lineTotal,
        saleUnit: saleUnit || (Number(unitsPerPack) > 1 ? 'loose' : 'strip'),
        unitsPerPack,
      })
    );

  const handleSave = async () => {
    if (savingRef.current) return;
    if (editingId ? !can('quotations.edit') : !can('quotations.create')) return;
    if (lines.length === 0) {
      toast({ title: 'Add at least one item', variant: 'destructive' });
      return;
    }
    if (lines.some((l) => l.quantity <= 0 || !Number.isFinite(l.sellingPrice) || l.sellingPrice < 0)) {
      toast({ title: 'Invalid qty or price on a line', variant: 'destructive' });
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const payload = {
        customerId: customerId || undefined,
        customerName,
        items: buildItemsPayload(),
        subtotal,
        discount: discountNum,
        tax: taxAmount,
        total: billTotal,
        notes: notes.trim() || undefined,
      };
      if (editingId) {
        await api.updateQuotation(editingId, payload);
        toast({ title: `Updated ${editingNumber || 'quote'}` });
        clearForm();
        await loadPage(page, listSearch);
      } else {
        await api.createQuotation(payload);
        toast({ title: 'Quotation saved' });
        clearForm();
        setPage(0);
        await loadPage(0, listSearch);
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

  const handleConvert = async () => {
    if (convertingRef.current) return;
    if (!convertTarget || !can('quotations.convert')) return;
    if (convertPay === 'credit' && !convertTarget.customerId) {
      toast({
        title: 'Credit needs a customer',
        description: enableCustomers
          ? 'Edit the quote and pick a customer first.'
          : 'Turn on Customer master in Settings to use credit sales.',
        variant: 'destructive',
      });
      return;
    }
    if (dayClosed) {
      toast({
        title: 'Day already closed',
        description: 'Sale will still be created — reopen day close if this date should stay open.',
      });
    }
    convertingRef.current = true;
    setConverting(true);
    try {
      const result = await api.convertQuotation(convertTarget.id, {
        paymentMethod: convertPay,
      });
      toast({
        title: 'Converted to sale',
        description: result?.invoice?.invoiceNumber
          ? `Invoice ${result.invoice.invoiceNumber}`
          : undefined,
      });
      setConvertTarget(null);
      await Promise.all([loadPage(page, listSearch), refreshData()]);
      if (result?.invoice?.id) {
        navigate(`/sales?id=${result.invoice.id}`);
      } else {
        navigate('/sales');
      }
    } catch (error: unknown) {
      toast({
        title: 'Convert failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      convertingRef.current = false;
      setConverting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !can('quotations.delete')) return;
    try {
      await api.deleteQuotation(deleteTarget.id);
      toast({ title: 'Quotation deleted' });
      if (selectedQuote?.id === deleteTarget.id) setSelectedQuote(null);
      if (editingId === deleteTarget.id) clearForm();
      await loadPage(page, listSearch);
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

  const handleCancel = async (q: Quotation) => {
    if (!can('quotations.edit')) return;
    try {
      await api.updateQuotation(q.id, { status: 'cancelled' });
      toast({ title: 'Quote cancelled' });
      await loadPage(page, listSearch);
    } catch (error: unknown) {
      toast({
        title: 'Cancel failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    }
  };

  const printQuote = async (q: Quotation) => {
    const taxable = Math.max(0, (Number(q.subtotal) || 0) - (Number(q.discount) || 0));
    const qTax =
      Number(q.tax) > 0
        ? Number(q.tax)
        : Math.max(0, Math.round(((Number(q.total) || 0) - taxable) * 100) / 100);
    const title = `Quotation ${q.quotationNumber}`;
    setPreviewTitle(title);
    setPreviewOpen(true);
    setPreviewHtml('');
    setPreviewLoading(true);
    try {
      const html = await renderJsreportHtml(
        simpleA4ToJsreport({
        title: 'Quotation',
        ...reportShopChrome(settings, shopType, logoUrl),
        subtitle: `${q.quotationNumber} · ${q.customerName} · ${formatDate(q.createdAt, 'short')} · ${q.status}`,
        kpis: [
          { label: 'Subtotal', value: formatMoney(q.subtotal) },
          ...(q.discount
            ? [{ label: 'Discount', value: formatMoney(q.discount) }]
            : []),
          ...(qTax > 0 ? [{ label: taxLabel, value: formatMoney(qTax) }] : []),
          { label: 'Total', value: formatMoney(q.total) },
        ],
        fileStem: 'Quotation',
        fileId: q.quotationNumber,
        timezone,
        columns: [
          { key: 'item', label: 'Item' },
          { key: 'qty', label: 'Qty', align: 'center' },
          { key: 'price', label: 'Price', align: 'right' },
          { key: 'amount', label: 'Amount', align: 'right' },
        ],
        rows: q.items.map((item) => ({
          item: `${item.productName}${
            item.saleUnit === 'loose'
              ? ` (${looseUnitWord})`
              : item.saleUnit === 'strip'
                ? ` (${stripUnitWord})`
                : ''
          }`,
          qty:
            item.saleUnit && item.unitsPerPack
              ? (pharmacyUx
                  ? formatPosSaleQtyLabel(item.quantity, item.saleUnit, item.unitsPerPack)
                  : formatSaleQtyLabel(item.quantity, item.saleUnit, item.unitsPerPack))
              : item.quantity,
          price: formatMoney(item.sellingPrice),
          amount: formatMoney(item.total),
        })),
        footerNote: q.notes ? `Notes: ${q.notes}` : undefined,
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (deleteTarget || convertTarget) return;
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
      if (e.key === 'F9') {
        e.preventDefault();
        void handleSave();
      }
      if (e.key === 'Enter' && document.activeElement === searchRef.current) {
        const term = searchTerm.trim();
        if (!term || productMatches.length === 0) return;
        e.preventDefault();
        addProduct(productMatches[0], 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    deleteTarget,
    convertTarget,
    lines,
    saving,
    searchTerm,
    productMatches,
    editingId,
    customerId,
    customerName,
    subtotal,
    discountNum,
    taxAmount,
    billTotal,
    notes,
    editingNumber,
  ]);

  const canSave = editingId ? can('quotations.edit') : can('quotations.create');

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Quotations"
        icon={FilePenLine}
        subtitle={
          editingId
            ? `Editing ${editingNumber}`
            : 'Estimate · Edit · Print · Convert to sale'
        }
        actions={
          <div className="flex flex-wrap gap-1.5">
            {(editingId || lines.length > 0) && (
              <Button type="button" size="sm" variant="outline" className="h-8" onClick={clearForm}>
                <Eraser className="h-3.5 w-3.5 mr-1" />
                Clear
              </Button>
            )}
            {canSave && (
              <Button
                type="button"
                size="sm"
                className="h-8 font-bold"
                disabled={saving || lines.length === 0}
                onClick={() => void handleSave()}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5 mr-1" />
                )}
                {editingId ? 'Update Quote' : 'Save Quote'}
              </Button>
            )}
          </div>
        }
      />

      <SectionPanel
        tone="inbound"
        title={editingId ? `Edit ${editingNumber}` : 'Build Quote'}
        icon={FileText}
        headerRight={
          lines.length > 0 ? (
            <Badge variant="secondary" className="normal-case font-normal">
              {lines.length} lines · {formatMoney(billTotal)}
            </Badge>
          ) : null
        }
      >
        <div className="p-3 grid grid-cols-2 md:grid-cols-4 gap-2.5">
          {enableCustomers && (
            <div className="flex flex-col gap-1">
              <Label className="text-xs font-semibold">Customer</Label>
              <AppSelect
                value={customerId || '__walkin__'}
                onChange={(v) => setCustomerId(v === '__walkin__' ? '' : v)}
                options={[
                  { value: '__walkin__', label: 'Walk-in' },
                  ...customers.map((c) => ({ value: c.id, label: c.name })),
                ]}
                className="h-9"
                isSearchable
              />
            </div>
          )}
          {(enableCustomers ? !customerId : true) && (
            <div className="flex flex-col gap-1">
              <Label className="text-xs font-semibold">
                {enableCustomers ? 'Name' : 'Name on quote'}
              </Label>
              <Input
                value={walkInName}
                onChange={(e) => setWalkInName(e.target.value)}
                className="h-9"
                placeholder={enableCustomers ? undefined : 'Optional'}
              />
            </div>
          )}
          <div className="relative flex flex-col gap-1">
            <Label className="text-xs font-semibold">
              Discount ({discountMode === 'percent' ? '%' : currency})
            </Label>
            <Input
              type="text"
              inputMode="decimal"
              value={discount}
              onChange={(e) => setDiscount(sanitizeDecimalTyping(e.target.value))}
              className="no-spinner h-9"
              placeholder="0.00"
              disabled={!can('discount.apply')}
            />
            {can('discount.apply') && discountMode === 'percent' && discountNum > 0 ? (
              <p className="pointer-events-none absolute left-0 top-full z-10 mt-0.5 whitespace-nowrap text-[10px] leading-none text-muted-foreground tabular-nums">
                = {formatMoney(discountNum)}
              </p>
            ) : null}
          </div>
          <div className="flex flex-col gap-1 col-span-2 md:col-span-1">
            <Label className="text-xs font-semibold">Notes</Label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="h-9"
              placeholder="Optional"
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
                placeholder="Scan / search… (Enter to add)"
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
                      {formatMoney(p.sellingPrice)} · {formatProductStockLabel(p)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        {lines.length > 0 && (
          <div className="border-t overflow-auto max-h-56">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/30 hover:bg-muted/30">
                  <TableHead className="h-7 text-xs">Item</TableHead>
                  <TableHead className="h-7 text-xs text-center w-16">Unit</TableHead>
                  <TableHead className="h-7 text-xs text-center w-28">Qty</TableHead>
                  <TableHead className="h-7 text-xs text-right w-24">Price</TableHead>
                  <TableHead className="h-7 text-xs text-right w-24">Amount</TableHead>
                  <TableHead className="h-7 w-8" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map((line) => {
                  const pack = line.pack || line.unitsPerPack || 0;
                  const looseOk = pack > 1;
                  const saleUnit = line.saleUnit || (looseOk ? 'loose' : 'strip');
                  return (
                    <TableRow key={line.key} className="text-sm">
                      <TableCell className="py-1 font-medium">{line.productName}</TableCell>
                      <TableCell className="py-1 text-center">
                        {looseOk ? (
                          <Button
                            type="button"
                            size="sm"
                            variant={saleUnit === 'loose' ? 'default' : 'secondary'}
                            className="h-6 px-2 text-[10px]"
                            onClick={() => toggleSaleUnit(line)}
                            title={`Toggle ${stripUnitWord} / ${looseUnitWord}`}
                          >
                            {unitToggleLabel(saleUnit)}
                          </Button>
                        ) : (
                          <span className="text-[10px] text-muted-foreground">{line.unit || '—'}</span>
                        )}
                      </TableCell>
                      <TableCell className="py-1 w-28">
                        <Input
                          type="text"
                          inputMode="numeric"
                          value={line.quantity}
                          onChange={(e) =>
                            updateLine(line.key, {
                              quantity: Math.max(1, parseInt(e.target.value, 10) || 1),
                            })
                          }
                          onKeyDown={(e) => {
                            const next = applyQtyAdjustKey(e, line.quantity, { min: 1, step: 1 });
                            if (next != null) updateLine(line.key, { quantity: next });
                          }}
                          className="no-spinner mx-auto h-6 w-14 text-center px-0.5 text-xs tabular-nums"
                          title="Qty — +/− to step"
                        />
                      </TableCell>
                      <TableCell className="py-1">
                        <Input
                          type="text"
                          inputMode="decimal"
                          value={
                            lineDecDraft[`rate:${line.key}`] != null
                              ? lineDecDraft[`rate:${line.key}`]
                              : Number.isFinite(line.sellingPrice)
                                ? roundDecimal(line.sellingPrice).toFixed(2)
                                : ''
                          }
                          disabled={!canOverrideRate}
                          title={
                            canOverrideRate
                              ? 'Edit rate (requires discount.apply)'
                              : 'Catalog price only — discount.apply required to override'
                          }
                          onFocus={(e) => {
                            if (!canOverrideRate) return;
                            setLineDecDraft((prev) => ({
                              ...prev,
                              [`rate:${line.key}`]: Number.isFinite(line.sellingPrice)
                                ? roundDecimal(line.sellingPrice).toFixed(2)
                                : '',
                            }));
                            e.target.select();
                          }}
                          onBlur={() =>
                            setLineDecDraft((prev) => {
                              const next = { ...prev };
                              delete next[`rate:${line.key}`];
                              return next;
                            })
                          }
                          onChange={(e) => {
                            if (!canOverrideRate) return;
                            const raw = sanitizeDecimalTyping(e.target.value);
                            setLineDecDraft((prev) => ({
                              ...prev,
                              [`rate:${line.key}`]: raw,
                            }));
                            if (raw.trim() === '') {
                              updateLine(line.key, { sellingPrice: NaN });
                              return;
                            }
                            const n = parseDecimalTyping(raw);
                            if (n != null) {
                              updateLine(line.key, { sellingPrice: Math.max(0, n) });
                            }
                          }}
                          className="no-spinner h-6 text-right text-xs"
                          placeholder="0.00"
                        />
                      </TableCell>
                      <TableCell className="py-1 text-right tabular-nums font-semibold">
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
                  );
                })}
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
                <span className="text-muted-foreground">
                  {discountLabel(
                    discountMode,
                    discountMode === 'percent'
                      ? discountInput
                      : discountPercentOfSubtotal(discountNum, subtotal)
                  )}
                </span>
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
              <span className="font-bold tabular-nums">{formatMoney(billTotal)}</span>
            </div>
          </div>
        )}
      </SectionPanel>

      <div className="grid min-h-0 flex-1 gap-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="flex min-h-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="flex shrink-0 flex-col gap-2 border-b bg-muted/50 px-3 py-1.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Saved Quotes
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
            <div className="relative w-full sm:w-56">
              <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
                placeholder="Search quote # / customer…"
                className="h-7 pl-7 text-xs"
              />
            </div>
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
                    <TableHead className="h-8 w-36" />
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
                      <TableRow
                        key={q.id}
                        className={cn(
                          'text-sm cursor-pointer',
                          selectedQuote?.id === q.id && 'bg-primary/5'
                        )}
                        onClick={() => setSelectedQuote(q)}
                      >
                        <TableCell className="py-1.5 font-mono text-xs">{q.quotationNumber}</TableCell>
                        <TableCell className="py-1.5">{q.customerName}</TableCell>
                        <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                          {formatMoney(q.total)}
                        </TableCell>
                        <TableCell className="py-1.5">
                          <Badge
                            variant={
                              q.status === 'converted'
                                ? 'secondary'
                                : q.status === 'cancelled'
                                  ? 'outline'
                                  : 'default'
                            }
                            className="h-5 text-[10px] capitalize"
                          >
                            {q.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="py-1.5 text-xs text-muted-foreground hidden sm:table-cell">
                          {formatDate(q.createdAt, 'short')}
                        </TableCell>
                        <TableCell className="py-1.5" onClick={(e) => e.stopPropagation()}>
                          <div className="flex gap-0.5 justify-end">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              title="Preview"
                              onClick={() => printQuote(q)}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                            {q.status === 'open' && can('quotations.edit') && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                title="Edit"
                                onClick={() => loadQuoteIntoForm(q)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {q.status === 'open' && can('quotations.convert') && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                title="Convert to sale"
                                onClick={() => {
                                  setConvertPay('cash');
                                  setConvertTarget(q);
                                }}
                              >
                                <ArrowRightLeft className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {q.status === 'open' && can('quotations.edit') && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                title="Cancel quote"
                                onClick={() => void handleCancel(q)}
                              >
                                <Ban className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {q.status !== 'converted' && can('quotations.delete') && (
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

        <div className="flex min-h-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
            Quote detail
          </div>
          <div className="app-h-scroll min-h-0 flex-1 p-3 text-sm">
            {!selectedQuote ? (
              <p className="text-muted-foreground text-center py-10">Select a quote to preview.</p>
            ) : (
              <div className="space-y-2">
                <div className="flex justify-between gap-2">
                  <div>
                    <p className="font-bold font-mono">{selectedQuote.quotationNumber}</p>
                    <p className="text-xs text-muted-foreground">{selectedQuote.customerName}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold tabular-nums">{formatMoney(selectedQuote.total)}</p>
                    <p className="text-xs text-muted-foreground capitalize">{selectedQuote.status}</p>
                  </div>
                </div>
                {selectedQuote.convertedInvoiceId && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => navigate(`/sales?id=${selectedQuote.convertedInvoiceId}`)}
                  >
                    Open invoice
                  </Button>
                )}
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/30 hover:bg-muted/30">
                      <TableHead className="h-7 text-xs">Item</TableHead>
                      <TableHead className="h-7 text-xs text-center">Qty</TableHead>
                      <TableHead className="h-7 text-xs text-right">Amt</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selectedQuote.items.map((item, i) => (
                      <TableRow key={`${item.productId}-${i}`}>
                        <TableCell className="py-1 text-xs">
                          {item.productName}
                          {item.saleUnit === 'loose'
                            ? ` · ${looseUnitWord}`
                            : item.saleUnit === 'strip'
                              ? ` · ${stripUnitWord}`
                              : ''}
                        </TableCell>
                        <TableCell className="py-1 text-center tabular-nums text-xs">
                          {item.quantity}
                        </TableCell>
                        <TableCell className="py-1 text-right tabular-nums text-xs">
                          {formatMoney(item.total)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <div className="space-y-1 border-t pt-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Subtotal</span>
                    <span className="font-semibold tabular-nums">
                      {formatMoney(selectedQuote.subtotal)}
                    </span>
                  </div>
                  {(Number(selectedQuote.discount) || 0) > 0 && (
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">
                        {discountLabel(
                          discountMode,
                          discountPercentOfSubtotal(
                            selectedQuote.discount,
                            selectedQuote.subtotal
                          )
                        )}
                      </span>
                      <span className="font-semibold tabular-nums">
                        −{formatMoney(selectedQuote.discount)}
                      </span>
                    </div>
                  )}
                  {(Number(selectedQuote.tax) || 0) > 0 && (
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">{taxLabel}</span>
                      <span className="font-semibold tabular-nums">
                        {formatMoney(selectedQuote.tax)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2 border-t pt-1">
                    <span className="font-medium">Total</span>
                    <span className="font-bold tabular-nums">
                      {formatMoney(selectedQuote.total)}
                    </span>
                  </div>
                </div>
                {selectedQuote.notes && (
                  <p className="text-xs text-muted-foreground">Notes: {selectedQuote.notes}</p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <HotkeyBar hint="Quotations">
        <Hotkey keys="F2" label="Item Search" />
        <Hotkey keys="F9" label={editingId ? 'Update' : 'Save Quote'} />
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

      <AlertDialog open={!!convertTarget} onOpenChange={(o) => !o && setConvertTarget(null)}>
        <AlertDialogContent
          onPointerDownOutside={dialogSelectOutsideGuard}
          onInteractOutside={dialogSelectOutsideGuard}
          onFocusOutside={dialogSelectOutsideGuard}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Convert to sale?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  Convert <strong className="text-foreground">{convertTarget?.quotationNumber}</strong>{' '}
                  ({formatMoney(convertTarget?.total || 0)}) into an invoice. Stock will be deducted
                  (FEFO).
                </p>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold text-foreground">Payment</Label>
                  <AppSelect
                    value={convertPay}
                    onChange={(v) => setConvertPay(v as PaymentMethod)}
                    options={PAYMENT_METHOD_OPTIONS.filter(
                      (opt) => enableCustomers || opt.id !== 'credit'
                    ).map((opt) =>
                      opt.id === 'credit'
                        ? {
                            value: opt.id,
                            label: convertTarget?.customerId
                              ? opt.label
                              : 'Credit (needs customer)',
                          }
                        : { value: opt.id, label: opt.label }
                    )}
                  />
                </div>
                {convertTarget && (
                  <ul className="text-xs max-h-28 overflow-auto border rounded-md p-2 space-y-0.5">
                    {convertTarget.items.map((item, i) => (
                      <li key={`${item.productId}-${i}`}>
                        {item.productName} × {item.quantity}
                        {item.saleUnit === 'loose'
                          ? ` ${looseUnitWord}`
                          : item.saleUnit === 'strip'
                            ? ` ${stripUnitWord}`
                            : ''}{' '}
                        · {formatMoney(item.total)}
                      </li>
                    ))}
                  </ul>
                )}
                {dayClosed && (
                  <p className="text-xs font-semibold text-amber-600">
                    Today's day is already closed — the sale will still be created.
                  </p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={converting}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={converting} onClick={() => void handleConvert()}>
              {converting ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
              Convert
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={previewTitle}
        html={previewLoading ? '' : previewHtml}
      />
    </PageShell>
  );
}
