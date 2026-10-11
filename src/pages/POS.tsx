import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import { useAuth } from '@/contexts/AuthContext';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { useConfirmTarget } from '@/hooks/useConfirmTarget';
import { printThermalReceipt } from '@/lib/print';
import { computeSaleBillTax, saleTaxCaption } from '@/lib/tax';
import { discountLabel, discountPercentOfSubtotal, discountDefaultFieldValue, resolveLineDiscount, sumLineDiscounts } from '@/lib/discount';
import { checkPosExpirySaleForDate, findBlockedCartLines, isExpiredProduct, posExpiryBlockMessage, posExpiryBlockTitle } from '@/lib/expiry';
import { mergePrintTemplate } from '@/lib/print/types';
import { HeldBillsDialog } from '@/components/pos/HeldBillsDialog';
import { PosCustomerDialog } from '@/components/pos/PosCustomerDialog';
import { VirtualProductLookup } from '@/components/pos/VirtualProductLookup';
import { QuickNewProductDialog } from '@/components/pos/QuickNewProductDialog';
import { InventoryAlertMenu } from '@/components/pos/InventoryAlertMenu';
import { BatchPickDialog } from '@/components/pos/BatchPickDialog';
import { ManagerOverrideDialog } from '@/components/pos/ManagerOverrideDialog';
import { CashierConfirmDialog } from '@/components/pos/CashierConfirmDialog';
import { SyncStatusBadge } from '@/components/SyncStatusBadge';
import {
  peekLegacyLocalHeldBills,
  writeLegacyLocalHeldBills,
  toInvoiceItems,
  toQuotationItems,
  quotationItemsToCartLines,
  type CartLine,
  type HeldBill,
} from '@/lib/posHeldBills';
import { saveLastInvoice, loadLastInvoice } from '@/lib/lastBill';
import {
  defaultSaleUnit,
  stockCapForLine,
  unitPriceForSale,
  initialAddQty,
  minLineQty,
  getPack,
  normalizePosQty,
  qtyStep,
  exceedsStockCap,
  maxQtyForSaleUnit,
} from '@/lib/posLooseCart';
import { cartUnitsReserved, productAfterCartReservation, saleQtyToTablets } from '@/lib/looseStock';
import {
  formatPosSaleQtyLabel,
  isPharmacyPos,
  pharmacySearchPlaceholder,
  posExpiryChip,
  filterGenericOnly,
  sortPosLookupStockLast,
} from '@/lib/posPharmacy';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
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
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { usePermissions } from '@/hooks/usePermissions';
import {
  Trash2,
  Search,
  ShoppingCart,
  Printer,
  Save,
  FileText,
  Eraser,
  PauseCircle,
  ListOrdered,
  AlertTriangle,
  UserPlus,
  UserPen,
  ChevronDown,
  Phone,
  Loader2,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { PosHotkeyBar } from '@/components/pos/PosHotkeyBar';
import { sanitizeDecimalTyping, parseDecimalTyping } from '@/lib/decimalTyping';
import { focusPosCartCell, handlePosCartCellKeyDown, scheduleFocusPosCartCell, type PosCartField } from '@/lib/posCartKeyboard';
import { applyQtyAdjustKey, qtyAdjustDirection } from '@/lib/qtyKeyboard';
import { api } from '@/lib/api';
import { Customer, Invoice, Product, type PaymentMethod, type ProductBatch, type Quotation } from '@/types/pos';
import { buildSingleTenderAmounts, PAYMENT_METHOD_OPTIONS, stripSaleNoteMeta } from '@/lib/paymentSplit';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';

/** Digits / phone-like search → phone field; otherwise name */
function splitCustomerPrefill(query: string): { name: string; phone: string } {
  const q = query.trim();
  if (!q) return { name: '', phone: '' };
  if (/^[\d\s+\-()]{6,}$/.test(q)) {
    return { name: '', phone: q.replace(/[^\d+]/g, '') };
  }
  return { name: q, phone: '' };
}

type PriceMode = 'retail' | 'wholesale';

function getUnitPrice(product: Product, mode: PriceMode) {
  if (mode === 'wholesale') {
    const w = product.wholesalePrice ?? 0;
    return w > 0 ? w : product.sellingPrice;
  }
  return product.sellingPrice;
}

function newCartLineId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** Bill-detail line amounts — number only (no currency symbol). */
function formatBillAmount(amount: number): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '—';
  return n.toFixed(2);
}

function isExactProductCode(product: Product, term: string): boolean {
  const q = term.trim().toLowerCase();
  if (!q) return false;
  return (
    (product.barcode || '').toLowerCase() === q ||
    (product.barcodeAlt || '').toLowerCase() === q ||
    product.sku.toLowerCase() === q
  );
}

function applyCartLineMoney(
  line: CartLine,
  discountMode: 'amount' | 'percent'
): CartLine {
  const price = Number.isFinite(line.sellingPrice) ? Math.max(0, line.sellingPrice) : 0;
  const qty = Math.max(0, Number(line.quantity) || 0);
  const total = Math.round(qty * price * 100) / 100;
  const resolved = resolveLineDiscount(total, {
    discountPercent: line.discountPercent,
    discount: line.discount,
    mode: discountMode,
  });
  return {
    ...line,
    total,
    discount: resolved.discount,
    discountPercent: resolved.discountPercent,
  };
}

/** Map legacy bill-only discount onto lines as a shared % when lines have no discounts. */
function hydrateLineDiscounts(
  lines: CartLine[],
  billDiscount: number,
  discountMode: 'amount' | 'percent',
  canApply: boolean
): CartLine[] {
  if (!canApply) {
    return lines.map((l) =>
      applyCartLineMoney({ ...l, discount: 0, discountPercent: undefined }, discountMode)
    );
  }
  const hasLineDisc = lines.some(
    (l) => (Number(l.discount) || 0) > 0.001 || (Number(l.discountPercent) || 0) > 0.001
  );
  if (hasLineDisc || billDiscount <= 0.001) {
    return lines.map((l) => applyCartLineMoney(l, discountMode));
  }
  const sub = lines.reduce((s, l) => {
    const gross =
      Number(l.total) ||
      Math.round((Number(l.quantity) || 0) * (Number(l.sellingPrice) || 0) * 100) / 100;
    return s + gross;
  }, 0);
  if (sub <= 0.001) return lines.map((l) => applyCartLineMoney(l, discountMode));
  const pct = Math.min(100, Math.round((billDiscount / sub) * 10000) / 100);
  return lines.map((l) =>
    applyCartLineMoney({ ...l, discountPercent: pct, discount: 0 }, 'percent')
  );
}

function sortFefoBatches(batches: ProductBatch[]) {
  return [...batches]
    .filter((b) => (Number(b.quantity) || 0) > 0 || (Number(b.looseQty) || 0) > 0)
    .sort((a, b) => {
      const ea = a.expiryDate ? String(a.expiryDate).slice(0, 10) : '9999-12-31';
      const eb = b.expiryDate ? String(b.expiryDate).slice(0, 10) : '9999-12-31';
      return ea.localeCompare(eb) || (a.batchNo || '').localeCompare(b.batchNo || '');
    });
}

type PendingAdd = {
  product: Product;
  qty: number;
  batch?: ProductBatch;
  expiryOverride?: boolean;
  batchFefoBypass?: boolean;
};

export default function POS() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const quoteQueryId = searchParams.get('quote');
  const quoteSellMode = searchParams.get('sell') === '1';
  const invoiceQueryId = searchParams.get('invoice');
  const {
    products,
    customers,
    addInvoice,
    addCustomer,
    updateCustomer,
    loading: posLoading,
    mergeProducts,
    clearSyncStatus,
    ensureLoaded,
  } = usePOS();
  const { user, isAdmin, acceptSession } = useAuth();
  /** Stamped on invoice from signed-in user (not shown on POS — sidebar already shows who is logged in). */
  const salesmanName = (user?.fullName || user?.email || '').trim();
  const { settings, logoUrl, settingsReady } = usePrintAssets();
  const { dayClosed } = useDayClosedStatus();
  const {
    formatMoney,
    timezone,
    todayKey,
    enableCustomers,
    showBatchExpiry,
    shopType,
    formatDate,
    discountMode,
    discountDefault,
    confirmCashierOnBill,
    enableQuotations,
  } = useShopLocale();
  const pharmacyUx = isPharmacyPos(shopType);
  const { toast } = useToast();
  const { can, canViewProfit } = usePermissions();
  const canApplyDiscount = can('discount.apply');
  const canWholesale = can('pos.wholesale') || isAdmin;
  const canCreateCustomer = can('customers.create');
  const canEditCustomer = can('customers.edit');
  const canCreateProduct = can('products.create');
  const canCreateQuotation = can('quotations.create');
  const canEditQuotation = can('quotations.edit');
  const canConvertQuotation = can('quotations.convert');
  const canEditInvoice = can('invoices.edit');

  const [cart, setCart] = useState<CartLine[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState('walk-in');
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerOpen, setCustomerOpen] = useState(false);
  const {
    target: customerDialog,
    open: customerFormOpen,
    ask: askCustomerDialog,
    close: closeCustomerDialog,
    onOpenChange: onCustomerDialogOpenChange,
  } = useConfirmTarget<'create' | 'edit'>();
  const [customerSaving, setCustomerSaving] = useState(false);
  /** Keeps newly created / picked customer visible even before list refresh */
  const [pickedCustomer, setPickedCustomer] = useState<Customer | null>(null);
  /** One-time name on bill — not saved to Customer Master */
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [createPrefill, setCreatePrefill] = useState<{ name: string; phone: string }>({
    name: '',
    phone: '',
  });
  /** Settings default applied to each new cart line (not a bill-level discount). */
  const lineDiscountDefault = useMemo(() => {
    if (!canApplyDiscount) return { discountPercent: undefined as number | undefined, discount: 0 };
    const prefill = discountDefaultFieldValue(discountDefault, discountMode);
    const n = Math.max(0, parseFloat(prefill) || 0);
    if (n <= 0) return { discountPercent: undefined, discount: 0 };
    if (discountMode === 'percent') return { discountPercent: Math.min(100, n), discount: 0 };
    return { discountPercent: undefined, discount: n };
  }, [canApplyDiscount, discountDefault, discountMode]);
  const [searchTerm, setSearchTerm] = useState('');
  const [quickNewOpen, setQuickNewOpen] = useState(false);
  /** Keyboard cursor in medicine lookup (−1 = none). */
  const [lookupCursor, setLookupCursor] = useState(-1);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [priceMode, setPriceMode] = useState<PriceMode>('retail');
  const [holdLabel, setHoldLabel] = useState('');
  const [activeLineId, setActiveLineId] = useState<string | null>(null);
  const [highlightProductId, setHighlightProductId] = useState<string | null>(null);
  const [remarks, setRemarks] = useState('');
  const [genericOnly, setGenericOnly] = useState(false);
  const [amountReceived, setAmountReceived] = useState('');
  // True once the cashier has typed their own Received amount for this bill —
  // stops the auto-sync-to-total effect from overwriting it as the cart changes.
  const receivedDirtyRef = useRef(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const savePrintRef = useRef(false);
  const [checkingOut, setCheckingOut] = useState(false);
  // Synchronous lock — `checkingOut` state only updates on the next render, so two
  // F9/Enter presses in the same tick (before React re-renders) can both slip past
  // an `if (checkingOut) return;` check and post the same bill twice.
  const checkingOutRef = useRef(false);
  const holdingRef = useRef(false);
  const quotingRef = useRef(false);
  const [quoting, setQuoting] = useState(false);
  const [editingQuoteId, setEditingQuoteId] = useState<string | null>(null);
  const [editingQuoteNumber, setEditingQuoteNumber] = useState<string | null>(null);
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const [editingInvoiceNumber, setEditingInvoiceNumber] = useState<string | null>(null);
  const [sellingQuoteId, setSellingQuoteId] = useState<string | null>(null);
  const [sellingQuoteNumber, setSellingQuoteNumber] = useState<string | null>(null);
  const quoteLoadRef = useRef<string | null>(null);
  const invoiceLoadRef = useRef<string | null>(null);
  const [heldOpen, setHeldOpen] = useState(false);
  const [heldBills, setHeldBills] = useState<HeldBill[]>([]);
  const [nowTick, setNowTick] = useState(() => Date.now());
  /** Shift+V temporary invoice margin (not always on screen) */
  const [marginOpen, setMarginOpen] = useState(false);
  const [confirmPayOpen, setConfirmPayOpen] = useState(false);
  const [cashierConfirmOpen, setCashierConfirmOpen] = useState(false);
  /** Salesman from bill-time cashier confirm (session may not have re-rendered yet). */
  const confirmedSalesmanRef = useRef<string | undefined>(undefined);
  const [lastInvoice, setLastInvoice] = useState<Invoice | null>(() => loadLastInvoice());
  /** Skip first priceMode effect so cart is not rewritten on mount */
  const priceModeReady = useRef(false);

  useEffect(() => {
    if (pharmacyUx && priceMode !== 'retail') setPriceMode('retail');
  }, [pharmacyUx, priceMode]);
  const [categories, setCategories] = useState<string[]>(['all']);
  const [lookupProducts, setLookupProducts] = useState<Product[]>([]);
  const [lookupLoading, setLookupLoading] = useState(true);
  const [lookupTotal, setLookupTotal] = useState(0);
  const {
    target: batchPick,
    open: batchPickOpen,
    ask: askBatchPick,
    close: closeBatchPick,
  } = useConfirmTarget<{ product: Product; qty: number; batches: ProductBatch[] }>();
  const {
    target: addOverride,
    open: addOverrideOpen,
    ask: askAddOverride,
    close: closeAddOverride,
    onOpenChange: onAddOverrideOpenChange,
  } = useConfirmTarget<PendingAdd>();
  const [checkoutOverrideOpen, setCheckoutOverrideOpen] = useState(false);
  const checkoutPinRef = useRef<string | undefined>();

  const managerPinConfigured = Boolean(mergePrintTemplate(settings?.templateConfig).managerPinConfigured);

  const searchRef = useRef<HTMLInputElement>(null);
  const holdLabelRef = useRef<HTMLInputElement>(null);
  const receivedRef = useRef<HTMLInputElement>(null);
  const scanBusyRef = useRef(false);
  /** productId → batches last fetched for FEFO / stock caps (qty +/-). */
  const batchesByProductRef = useRef(new Map<string, ProductBatch[]>());

  const rememberBatches = useCallback((productId: string, rows: ProductBatch[]) => {
    batchesByProductRef.current.set(productId, rows);
  }, []);

  const resolveCartBatch = useCallback((productId: string, batchId?: string | null) => {
    if (!batchId) return undefined;
    return batchesByProductRef.current.get(productId)?.find((b) => b.id === batchId);
  }, []);

  /** Prefetch batches for cart lines so qty caps use batch on-hand (not full product stock). */
  const ensureBatchesForLines = useCallback(
    async (lines: CartLine[], { force = false }: { force?: boolean } = {}) => {
      if (!showBatchExpiry) return;
      const ids = [
        ...new Set(
          lines
            .map((l) => l.productId)
            .filter(
              (id): id is string =>
                Boolean(id) && (force || !batchesByProductRef.current.has(id))
            )
        ),
      ];
      await Promise.all(
        ids.map(async (productId) => {
          try {
            const rows = sortFefoBatches((await api.getProductBatches(productId)) as ProductBatch[]);
            rememberBatches(productId, rows);
          } catch {
            // stock caps fall back to product stock until next fetch
          }
        })
      );
    },
    [showBatchExpiry, rememberBatches]
  );

  const invalidateBatchCache = useCallback((productIds: string[]) => {
    for (const id of productIds) {
      if (id) batchesByProductRef.current.delete(id);
    }
  }, []);

  const refreshHeldBills = useCallback(async () => {
    try {
      const rows = (await api.getHeldBills()) as HeldBill[];
      setHeldBills(Array.isArray(rows) ? rows : []);
    } catch {
      // Keep last known list — transient API errors should not look like "no holds".
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  /** Load held bills from DB; migrate legacy localStorage once */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let rows = (await api.getHeldBills()) as HeldBill[];
        if (!cancelled) setHeldBills(Array.isArray(rows) ? rows : []);

        const legacy = peekLegacyLocalHeldBills();
        if (legacy.length === 0) return;

        const failed: HeldBill[] = [];
        for (const bill of legacy) {
          try {
            await api.createHeldBill({
              customerId: bill.customerId,
              customerName: bill.customerName,
              items: bill.items,
              discount: bill.discount,
              priceMode: bill.priceMode,
              subtotal: bill.subtotal,
              label: bill.label,
              salesman: bill.salesman,
            });
          } catch {
            failed.push(bill);
          }
        }
        writeLegacyLocalHeldBills(failed);
        rows = (await api.getHeldBills()) as HeldBill[];
        if (!cancelled) setHeldBills(Array.isArray(rows) ? rows : []);
      } catch {
        // Keep prior state on load failure.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /** Retail/wholesale: update catalog rates only; keep manually edited (locked) rates */
  useEffect(() => {
    if (!priceModeReady.current) {
      priceModeReady.current = true;
      return;
    }
    setCart((prev) =>
      prev.map((item) => {
        if (item.rateLocked) return item;
        const product = products.find((p) => p.id === item.productId);
        if (!product) return item;
        const stripCatalog = getUnitPrice(product, priceMode);
        // A loose/tablet line must scale the strip catalog price down per-tablet —
        // otherwise switching retail/wholesale re-prices a loose line at the full
        // strip price (e.g. 1 tablet billed at the 10-tablet strip price).
        const pack = getPack(product);
        const unitPrice = unitPriceForSale(
          stripCatalog,
          item.saleUnit || defaultSaleUnit(product),
          pack
        );
        if (Math.abs(item.sellingPrice - unitPrice) < 0.001) return item;
        return applyCartLineMoney({ ...item, sellingPrice: unitPrice }, discountMode);
      })
    );
    // only when priceMode changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceMode]);

  // Lean lookup: server search/pagination — stock patched from context cache when present
  const productsById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  /** Exact barcode / alt / SKU → product (scanner path O(1)). */
  const productsByCode = useMemo(() => {
    const map = new Map<string, Product>();
    const index = (list: Product[]) => {
      for (const p of list) {
        const barcode = (p.barcode || '').trim().toLowerCase();
        const alt = (p.barcodeAlt || '').trim().toLowerCase();
        const sku = (p.sku || '').trim().toLowerCase();
        if (barcode) map.set(barcode, p);
        if (alt) map.set(alt, p);
        if (sku) map.set(sku, p);
      }
    };
    index(products);
    index(lookupProducts);
    return map;
  }, [products, lookupProducts]);

  const filteredProducts = useMemo(() => {
    return lookupProducts.map((p) => productsById.get(p.id) || p);
  }, [lookupProducts, productsById]);

  const displayProducts = useMemo(() => {
    let list = filteredProducts;
    if (cart.length > 0) {
      // One pass over cart → reserved units by product (avoids O(cart) per lookup row)
      const reservedById = new Map<string, number>();
      for (const line of cart) {
        const p = productsById.get(line.productId);
        if (!p) continue;
        const add = cartUnitsReserved([line], p);
        reservedById.set(line.productId, (reservedById.get(line.productId) || 0) + add);
      }
      list = list.map((p) => {
        const reserved = reservedById.get(p.id) || 0;
        return reserved > 0 ? productAfterCartReservation(p, reserved) : p;
      });
    }
    if (pharmacyUx && genericOnly && searchTerm.trim()) {
      list = filterGenericOnly(list, searchTerm);
    }
    if (pharmacyUx && searchTerm.trim()) {
      const q = searchTerm.trim().toLowerCase();
      list = [...list].sort((a, b) => {
        const score = (p: Product) => {
          const gen = (p.genericName || '').toLowerCase();
          const name = p.name.toLowerCase();
          if (gen === q || name === q) return 0;
          if (gen.startsWith(q)) return 1;
          if (gen.includes(q)) return 2;
          if (name.startsWith(q)) return 3;
          return 4;
        };
        return score(a) - score(b);
      });
    }
    return sortPosLookupStockLast(list);
  }, [filteredProducts, cart, productsById, pharmacyUx, searchTerm, genericOnly]);

  useEffect(() => {
    setLookupCursor(displayProducts.length > 0 && searchTerm.trim() ? 0 : -1);
  }, [searchTerm, displayProducts.length]);

  useEffect(() => {
    void api
      .getProductCategories()
      .then((cats) => setCategories(['all', ...cats]))
      .catch(() => setCategories(['all']));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const handle = window.setTimeout(async () => {
      setLookupLoading(true);
      try {
        const page = await api.getProductsPage({
          q: searchTerm.trim() || undefined,
          category: selectedCategory !== 'all' ? selectedCategory : undefined,
          limit: 150,
          offset: 0,
        });
        if (cancelled) return;
        const items = page.items as Product[];
        setLookupProducts(items);
        setLookupTotal(page.total);
        mergeProducts(items);
      } catch {
        // Keep last successful lookup — transient errors should not empty the grid mid-sale.
        if (!cancelled) {
          toast({
            title: 'Product search failed',
            description: 'Showing previous results. Try again.',
            variant: 'destructive',
          });
        }
      } finally {
        if (!cancelled) setLookupLoading(false);
      }
    }, searchTerm.trim() ? 200 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [searchTerm, selectedCategory, mergeProducts, toast]);

  const selectedCustomerObj = useMemo(() => {
    if (selectedCustomer === 'walk-in') return null;
    const fromList = customers.find((c) => c.id === selectedCustomer);
    if (fromList) return fromList;
    if (pickedCustomer?.id === selectedCustomer) return pickedCustomer;
    return null;
  }, [customers, selectedCustomer, pickedCustomer]);

  const customerName =
    selectedCustomerObj?.name || guestName.trim() || 'Walk-in Customer';
  const isGuestOnBill = !selectedCustomerObj && !!guestName.trim();

  useEffect(() => {
    if (enableCustomers) return;
    setSelectedCustomer('walk-in');
    setPickedCustomer(null);
    setCustomerOpen(false);
    closeCustomerDialog();
    setCustomerQuery('');
    setPaymentMethod((m) => (m === 'credit' ? 'cash' : m));
  }, [enableCustomers, closeCustomerDialog]);

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    const list = !q
      ? customers
      : customers.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.phone.includes(q) ||
            (c.email || '').toLowerCase().includes(q)
        );
    return list.slice(0, 40);
  }, [customers, customerQuery]);

  const resolveProduct = useCallback(
    async (term: string): Promise<Product | undefined> => {
      const q = term.trim().toLowerCase();
      if (!q) return undefined;
      const byCode = productsByCode.get(q);
      if (byCode) return productsById.get(byCode.id) || byCode;
      const fromCache = (list: Product[]) => {
        if (pharmacyUx) {
          return (
            list.find((p) => (p.genericName || '').toLowerCase() === q) ||
            list.find((p) => p.name.toLowerCase() === q) ||
            list.find((p) => (p.genericName || '').toLowerCase().includes(q)) ||
            list.find(
              (p) =>
                p.name.toLowerCase().includes(q) ||
                p.sku.toLowerCase().includes(q) ||
                (p.barcode || '').toLowerCase().includes(q) ||
                (p.barcodeAlt || '').toLowerCase().includes(q)
            )
          );
        }
        return (
          list.find((p) => p.name.toLowerCase() === q) ||
          list.find((p) => (p.genericName || '').toLowerCase() === q) ||
          list.find(
            (p) =>
              p.name.toLowerCase().includes(q) ||
              (p.genericName || '').toLowerCase().includes(q) ||
              p.sku.toLowerCase().includes(q) ||
              (p.barcode || '').toLowerCase().includes(q) ||
              (p.barcodeAlt || '').toLowerCase().includes(q)
          )
        );
      };
      const local = fromCache(lookupProducts) || fromCache(products);
      if (local) return productsById.get(local.id) || local;
      try {
        const hits = (await api.getProducts({ q: term.trim(), limit: 8 })) as Product[];
        mergeProducts(hits);
        const exact = hits.find(
          (p) =>
            (p.barcode || '').toLowerCase() === q ||
            (p.barcodeAlt || '').toLowerCase() === q ||
            p.sku.toLowerCase() === q
        );
        return exact || fromCache(hits);
      } catch {
        return undefined;
      }
    },
    [lookupProducts, products, productsByCode, productsById, mergeProducts, pharmacyUx]
  );

  const resolveProductById = useCallback(
    (productId: string) =>
      productsById.get(productId) || lookupProducts.find((p) => p.id === productId),
    [productsById, lookupProducts]
  );

  const commitAddToCart = useCallback(
    (
      product: Product,
      qty: number,
      opts?: {
        batch?: ProductBatch;
        expiryOverride?: boolean;
        batchFefoBypass?: boolean;
      }
    ) => {
      const batch = opts?.batch;
      const expiryOverride = opts?.expiryOverride === true;
      const batchFefoBypass = opts?.batchFefoBypass === true;
      const lineExpiryDate = batch ? batch.expiryDate : product.expiryDate;
      const pack = getPack(product);
      const saleUnit = defaultSaleUnit(product);
      const stockCap = stockCapForLine(product, batch, pack);

      if (stockCap < 1) {
        toast({ title: 'Out of stock', variant: 'destructive' });
        return;
      }

      const stripPrice = getUnitPrice(product, priceMode);
      const unitPrice = unitPriceForSale(stripPrice, saleUnit, pack);

      const batchId = batch?.id;
      const batchNo = batch?.batchNo;
      const availLabel = (tabs: number) =>
        pack && pack > 1
          ? `Available: ${maxQtyForSaleUnit(tabs, saleUnit, pack)} pcs`
          : `Available: ${tabs}`;

      let focusQtyLineId = '';
      setCart((prev) => {
        const existing = prev.find(
          (item) =>
            item.productId === product.id &&
            (item.selectedBatchId || '') === (batchId || '') &&
            !!item.expiryOverride === expiryOverride &&
            !!item.batchFefoBypass === batchFefoBypass &&
            (item.saleUnit || defaultSaleUnit(product)) === saleUnit
        );
        if (existing) {
          const reservedExcl = cartUnitsReserved(
            prev.filter((item) => item.lineId !== existing.lineId),
            product
          );
          const avail = Math.max(0, stockCap - reservedExcl);
          const nextQty =
            pack && pack > 1
              ? normalizePosQty(existing.quantity + (qty || 1), avail, saleUnit, pack)
              : Math.min(avail, existing.quantity + Math.max(1, Math.floor(qty || 1)));
          if (nextQty <= existing.quantity + 1e-9) {
            toast({
              title: 'Insufficient stock',
              description: availLabel(avail),
              variant: 'destructive',
            });
            return prev;
          }
          const price = existing.rateLocked ? existing.sellingPrice : unitPrice;
          const focusId = existing.lineId || existing.productId;
          setActiveLineId(focusId);
          focusQtyLineId = focusId;
          return prev.map((item) =>
            item.lineId === existing.lineId
              ? applyCartLineMoney(
                  {
                    ...item,
                    quantity: nextQty,
                    sellingPrice: price,
                  },
                  discountMode
                )
              : item
          );
        }

        const reservedExcl = cartUnitsReserved(prev, product);
        const avail = Math.max(0, stockCap - reservedExcl);
        const addQty = initialAddQty(qty, saleUnit, pack, avail);
        if (addQty <= 0 || exceedsStockCap(addQty, saleUnit, pack, avail)) {
          toast({
            title: avail < 1 ? 'Out of stock' : 'Insufficient stock',
            description: availLabel(avail),
            variant: 'destructive',
          });
          return prev;
        }
        const lineId = newCartLineId();
        setActiveLineId(lineId);
        focusQtyLineId = lineId;
        return [
          ...prev,
          applyCartLineMoney(
            {
              lineId,
              productId: product.id,
              productName: product.name,
              sku: product.sku,
              quantity: addQty,
              costPrice:
                pack && pack > 1 && saleUnit === 'loose'
                  ? (product.costPrice ?? 0) / pack
                  : (product.costPrice ?? 0),
              sellingPrice: unitPrice,
              total: 0,
              discountPercent: lineDiscountDefault.discountPercent,
              discount: lineDiscountDefault.discount,
              rateLocked: false,
              selectedBatchId: batchId,
              selectedBatchNo: batchNo,
              lineExpiryDate,
              expiryOverride: expiryOverride || undefined,
              batchFefoBypass: batchFefoBypass || undefined,
              saleUnit,
              unitsPerPack: pack && pack > 1 ? pack : undefined,
              ...(product.taxRatePercent != null && Number.isFinite(Number(product.taxRatePercent))
                ? { taxRatePercent: Number(product.taxRatePercent) }
                : {}),
            },
            discountMode
          ),
        ];
      });

      if (focusQtyLineId) scheduleFocusPosCartCell(focusQtyLineId, 'qty');

      if (!products.some((p) => p.id === product.id)) {
        mergeProducts([product]);
      }
      setHighlightProductId(product.id);
      window.setTimeout(() => setHighlightProductId(null), 600);

      if (showBatchExpiry) {
        const tpl = mergePrintTemplate(settings?.templateConfig);
        const chip = posExpiryChip(lineExpiryDate, formatDate, tpl.expiryWarnDays);
        const detail: string[] = [];
        const loc = String(product.location || '').trim();
        if (loc) detail.push(loc);
        if (batch?.batchNo) detail.push(`Batch ${batch.batchNo}`);
        if (chip) detail.push(`Exp ${chip.label}`);
        const added =
          pack && pack > 1
            ? formatPosSaleQtyLabel(Math.max(1, qty || 1), saleUnit, pack)
            : `${Math.max(1, qty || 1)} × ${formatMoney(unitPrice)}`;
        detail.push(added);
        toast({
          title: (product.genericName || product.name).slice(0, 48),
          description: detail.join(' · '),
          duration: 2200,
        });
      }
    },
    [
      products,
      priceMode,
      toast,
      mergeProducts,
      showBatchExpiry,
      settings,
      formatDate,
      formatMoney,
      discountMode,
      lineDiscountDefault,
    ]
  );

  const addToCart = useCallback(
    (productId: string, qty = 1, productHint?: Product) => {
      return (async () => {
        const product =
          productHint ||
          products.find((p) => p.id === productId) ||
          lookupProducts.find((p) => p.id === productId);
        if (!product) return;

        const pack = getPack(product);
        const cap = stockCapForLine(product, undefined, pack);
        if (cap < 1) {
          toast({ title: 'Out of stock', variant: 'destructive' });
          return;
        }

        const tpl = mergePrintTemplate(settings?.templateConfig);
        let batch: ProductBatch | undefined;

        if (showBatchExpiry) {
          try {
            const rows = sortFefoBatches((await api.getProductBatches(product.id)) as ProductBatch[]);
            rememberBatches(product.id, rows);
            if (rows.length > 1) {
              askBatchPick({ product, qty, batches: rows });
              return;
            }
            if (rows.length === 1) batch = rows[0];
          } catch {
            // FEFO on server when batches unavailable
          }
        }

        const expiryDate = batch ? batch.expiryDate : product.expiryDate;
        const expiryCheck = checkPosExpirySaleForDate(product.name, expiryDate, {
          enforceExpiry: showBatchExpiry,
          expiryWarnDays: tpl.expiryWarnDays,
          today: todayKey(),
        });

        if (expiryCheck.block && !managerPinConfigured) {
          toast({
            title: posExpiryBlockTitle(expiryCheck.blockReason ?? 'expired'),
            description: posExpiryBlockMessage(
              product.name,
              expiryDate,
              expiryCheck.blockReason ?? 'expired'
            ),
            variant: 'destructive',
          });
          return;
        }

        if (expiryCheck.block && managerPinConfigured) {
          askAddOverride({ product, qty, batch, expiryOverride: false });
          return;
        }

        if (expiryCheck.warn) {
          toast({
            title: 'Expiry / FEFO',
            description: expiryCheck.warn,
            variant: 'destructive',
          });
        }

        commitAddToCart(product, qty, { batch });
      })();
    },
    [
      products,
      lookupProducts,
      toast,
      settings,
      showBatchExpiry,
      todayKey,
      managerPinConfigured,
      commitAddToCart,
      rememberBatches,
      askAddOverride,
      askBatchPick,
    ]
  );

  const handleAddOverrideVerified = useCallback(
    (pin: string) => {
      if (!addOverride) return;
      const { product, qty, batch, batchFefoBypass } = addOverride;
      checkoutPinRef.current = pin;
      closeAddOverride();
      commitAddToCart(product, qty, {
        batch,
        expiryOverride: true,
        batchFefoBypass,
      });
      toast({ title: 'Manager override', description: `${product.name} added with override.` });
    },
    [addOverride, closeAddOverride, commitAddToCart, toast]
  );

  const handleScanAdd = () => {
    void (async () => {
      const term = searchTerm.trim();
      if (!term) {
        searchRef.current?.focus();
        return;
      }
      if (scanBusyRef.current) return;
      scanBusyRef.current = true;
      try {
        // Exact barcode/SKU → add immediately (scanner path)
        const codeHit = productsByCode.get(term.toLowerCase());
        const exactLocal =
          (codeHit && (productsById.get(codeHit.id) || codeHit)) ||
          displayProducts.find((p) => isExactProductCode(p, term)) ||
          products.find((p) => isExactProductCode(p, term)) ||
          lookupProducts.find((p) => isExactProductCode(p, term));
        if (exactLocal) {
          await addToCart(exactLocal.id, 1, exactLocal);
          setSearchTerm('');
          setLookupCursor(-1);
          return;
        }

        // Keyboard-highlighted lookup row
        if (lookupCursor >= 0 && lookupCursor < displayProducts.length) {
          const picked = displayProducts[lookupCursor];
          await addToCart(picked.id, 1, picked);
          setSearchTerm('');
          setLookupCursor(-1);
          return;
        }

        // Single visible match
        if (displayProducts.length === 1) {
          await addToCart(displayProducts[0].id, 1, displayProducts[0]);
          setSearchTerm('');
          setLookupCursor(-1);
          return;
        }

        // Fallback resolve (API) — still used when list not loaded yet
        const product = await resolveProduct(term);
        if (!product) {
          toast({ title: 'Item not found', description: term, variant: 'destructive' });
          return;
        }
        // Ambiguous name match: prefer selecting from list when multiple hits
        if (
          !isExactProductCode(product, term) &&
          displayProducts.length > 1 &&
          !displayProducts.some((p) => p.id === product.id && isExactProductCode(p, term))
        ) {
          setLookupCursor(0);
          toast({
            title: 'Select medicine',
            description: 'Use ↑↓ then Enter — or scan barcode / type exact code',
          });
          return;
        }
        await addToCart(product.id, 1, product);
        setSearchTerm('');
        setLookupCursor(-1);
      } finally {
        scanBusyRef.current = false;
      }
    })();
  };

  const updateQuantity = (lineId: string, nextQty: number) => {
    setCart((prev) => {
      const line = prev.find((item) => (item.lineId || item.productId) === lineId);
      if (!line) return prev;
      const product =
        products.find((p) => p.id === line.productId) ||
        lookupProducts.find((p) => p.id === line.productId);
      if (!product) return prev;
      const pack = getPack(product);
      const saleUnit =
        pack && pack > 1 ? 'loose' : line.saleUnit || defaultSaleUnit(product);
      const stockCap = stockCapForLine(
        product,
        resolveCartBatch(line.productId, line.selectedBatchId),
        pack
      );
      const reservedOthers = cartUnitsReserved(
        prev.filter((item) => (item.lineId || item.productId) !== lineId),
        product
      );
      const availableTablets = Math.max(0, stockCap - reservedOthers);
      const minQ = minLineQty(saleUnit, pack);
      const rawQty =
        pack && pack > 1
          ? normalizePosQty(nextQty, availableTablets, saleUnit, pack)
          : Math.max(0, Math.min(availableTablets, Math.floor(nextQty)));
      const qty = Math.max(minQ, rawQty);
      return prev.map((item) =>
        (item.lineId || item.productId) === lineId
          ? applyCartLineMoney({ ...item, quantity: qty, saleUnit }, discountMode)
          : item
      );
    });
  };

  const updateLineDiscountPercent = (lineId: string, pctRaw: number) => {
    if (!canApplyDiscount) return;
    const pct = Math.min(
      100,
      Math.max(0, Math.round((Number.isFinite(pctRaw) ? pctRaw : 0) * 100) / 100)
    );
    setCart((prev) =>
      prev.map((item) =>
        (item.lineId || item.productId) === lineId
          ? applyCartLineMoney(
              {
                ...item,
                discountPercent: pct > 0 ? pct : undefined,
                discount: 0,
              },
              'percent'
            )
          : item
      )
    );
  };

  const removeFromCart = (lineId: string) => {
    setCart((prev) => prev.filter((item) => (item.lineId || item.productId) !== lineId));
    if (activeLineId === lineId) setActiveLineId(null);
  };

  const duplicateActiveLine = () => {
    if (!activeLineId) {
      toast({ title: 'Select a line first', variant: 'destructive' });
      return;
    }
    const line = cart.find((item) => (item.lineId || item.productId) === activeLineId);
    if (!line) return;
    const product =
      products.find((p) => p.id === line.productId) ||
      lookupProducts.find((p) => p.id === line.productId);
    if (product) {
      const pack = getPack(product);
      const stockCap = stockCapForLine(
        product,
        resolveCartBatch(line.productId, line.selectedBatchId),
        pack
      );
      const reserved = cartUnitsReserved(cart, product);
      const need = saleQtyToTablets(
        Number(line.quantity) || 0,
        line.saleUnit || defaultSaleUnit(product),
        pack || 1
      );
      if (reserved + need > stockCap + 0.001) {
        toast({
          title: 'Not enough stock to duplicate',
          description: product.name,
          variant: 'destructive',
        });
        return;
      }
    }
    const lineId = newCartLineId();
    setCart((prev) => [...prev, { ...line, lineId }]);
    setActiveLineId(lineId);
    toast({ title: 'Line duplicated' });
  };

  const clearBill = () => {
    setCart([]);
    setSelectedCustomer('walk-in');
    setPickedCustomer(null);
    setGuestName('');
    setGuestPhone('');
    setCustomerQuery('');
    setSearchTerm('');
    setActiveLineId(null);
    setPriceMode('retail');
    setHoldLabel('');
    setRemarks('');
    setAmountReceived('');
    receivedDirtyRef.current = false;
    setPaymentMethod('cash');
    setGenericOnly(false);
    closeBatchPick();
    closeAddOverride();
    setCheckoutOverrideOpen(false);
    setConfirmPayOpen(false);
    setCheckingOut(false);
    clearSyncStatus();
    checkoutPinRef.current = undefined;
    setEditingQuoteId(null);
    setEditingQuoteNumber(null);
    setEditingInvoiceId(null);
    setEditingInvoiceNumber(null);
    setSellingQuoteId(null);
    setSellingQuoteNumber(null);
    quoteLoadRef.current = null;
    invoiceLoadRef.current = null;
    searchRef.current?.focus();
  };

  const openNewCustomer = () => {
    if (!canCreateCustomer) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      return;
    }
    setCreatePrefill(splitCustomerPrefill(customerQuery));
    askCustomerDialog('create');
  };

  const openEditCustomer = () => {
    if (!selectedCustomerObj) {
      toast({ title: 'Select a customer to edit', variant: 'destructive' });
      return;
    }
    if (!canEditCustomer) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      return;
    }
    askCustomerDialog('edit');
  };

  const applyGuestOnBill = (data: { name: string; phone?: string }) => {
    setSelectedCustomer('walk-in');
    setPickedCustomer(null);
    setGuestName(data.name.trim());
    setGuestPhone(data.phone?.trim() || '');
    closeCustomerDialog();
    setCustomerOpen(false);
    setCustomerQuery('');
    setCreatePrefill({ name: '', phone: '' });
    toast({
      title: 'Name on this bill only',
      description: 'Not saved to Customers',
    });
    searchRef.current?.focus();
  };

  const handleCustomerSave = async (data: {
    name: string;
    phone: string;
    email?: string;
    address?: string;
  }) => {
    setCustomerSaving(true);
    try {
      if (customerDialog === 'edit' && selectedCustomerObj) {
        const updated = await updateCustomer(selectedCustomerObj.id, data);
        setPickedCustomer(updated);
        setSelectedCustomer(updated.id);
        setGuestName('');
        setGuestPhone('');
        toast({ title: 'Customer updated', description: data.name });
      } else {
        const created = await addCustomer(data);
        setPickedCustomer(created);
        setSelectedCustomer(created.id);
        setGuestName('');
        setGuestPhone('');
        toast({ title: 'Customer saved & selected', description: data.name });
      }
      closeCustomerDialog();
      setCustomerOpen(false);
      setCustomerQuery('');
      setCreatePrefill({ name: '', phone: '' });
      searchRef.current?.focus();
    } catch (error) {
      toast({
        title: 'Customer save failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setCustomerSaving(false);
    }
  };

  const subtotal = cart.reduce((sum, item) => sum + item.total, 0);
  const discountValue = canApplyDiscount ? sumLineDiscounts(cart) : 0;
  const cartLineKeys = useMemo(
    () => cart.map((item) => item.lineId || item.productId),
    [cart]
  );
  const cartEditFields = useMemo((): PosCartField[] => {
    const fields: PosCartField[] = ['qty'];
    if (canApplyDiscount) fields.push('disc');
    return fields;
  }, [canApplyDiscount]);

  /** While focused, keep raw Disc% text so "9.08" can be typed. */
  const [discDraftByLine, setDiscDraftByLine] = useState<Record<string, string>>({});
  const discDraftRef = useRef(discDraftByLine);
  discDraftRef.current = discDraftByLine;

  const discPercentDisplay = (item: CartLine) => {
    let n = 0;
    if (Number(item.discountPercent) > 0) n = Number(item.discountPercent);
    else if (item.discount && item.total > 0) n = ((item.discount || 0) / item.total) * 100;
    else return '';
    return (Math.round(n * 100) / 100).toFixed(2);
  };

  const commitDiscDraft = useCallback(
    (lineKey: string) => {
      const raw = discDraftRef.current[lineKey];
      if (raw === undefined) return;
      const n = parseDecimalTyping(raw);
      if (n != null) {
        updateLineDiscountPercent(lineKey, Math.min(100, Math.max(0, n)));
      } else if (raw.trim() === '' || raw.trim() === '.') {
        updateLineDiscountPercent(lineKey, 0);
      } else if (/^\d+\.$/.test(raw.trim())) {
        // Trailing dot on blur → treat as integer (9. → 9)
        updateLineDiscountPercent(
          lineKey,
          Math.min(100, Math.max(0, parseFloat(raw) || 0))
        );
      }
      setDiscDraftByLine((prev) => {
        if (!(lineKey in prev)) return prev;
        const next = { ...prev };
        delete next[lineKey];
        return next;
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canApplyDiscount, discountMode]
  );
  const focusSearchHome = useCallback(() => {
    searchRef.current?.focus();
    searchRef.current?.select();
  }, []);

  const onCartCellKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLInputElement>, lineKey: string, field: PosCartField) => {
      handlePosCartCellKeyDown(e, {
        lineKey,
        field,
        lineKeys: cartLineKeys,
        fields: cartEditFields,
        setActiveLineId,
        onLeaveGrid: focusSearchHome,
      });
    },
    [cartLineKeys, cartEditFields, focusSearchHome]
  );
  const taxTpl = mergePrintTemplate(settings?.templateConfig);
  const billTax = computeSaleBillTax({
    lines: cart.map((item) => ({
      total: item.total,
      discount: item.discount,
      taxRatePercent: item.taxRatePercent,
    })),
    discount: discountValue,
    taxEnabled: taxTpl.taxEnabled,
    taxRatePercent: taxTpl.taxRatePercent,
    taxInclusive: taxTpl.taxInclusive,
  });
  const taxAmount = billTax.tax;
  const total = billTax.total;
  const totalCost = cart.reduce((sum, item) => sum + item.costPrice * item.quantity, 0);
  const profit = billTax.netExTax - totalCost;
  const profitPct = billTax.netExTax > 0 ? (profit / billTax.netExTax) * 100 : 0;
  const totalQty = cart.reduce((sum, item) => sum + item.quantity, 0);
  const taxLabel = taxTpl.taxLabel || 'VAT';
  const taxCaption = saleTaxCaption(taxLabel, {
    shopRate: taxTpl.taxRatePercent,
    inclusive: billTax.inclusive,
    mixedRates: billTax.mixedRates,
    items: cart,
  });

  const openMarginPeek = () => {
    if (!canViewProfit) {
      toast({
        title: 'Permission denied',
        description: 'Profit view is not allowed for this account.',
        variant: 'destructive',
      });
      return;
    }
    if (cart.length === 0) {
      toast({ title: 'Bill is empty', variant: 'destructive' });
      return;
    }
    setMarginOpen(true);
  };

  const receivedValue = Math.max(0, parseFloat(amountReceived) || 0);
  const changeDue =
    paymentMethod === 'cash' ? Math.round((receivedValue - total) * 100) / 100 : 0;

  // Keep tendered amount in sync with net total (exact cash by default) —
  // but only until the cashier has actually typed their own Received amount, so
  // adding one more item after they've entered real cash tendered doesn't silently
  // wipe it back down (and zero out the Change Due they already showed the customer).
  useEffect(() => {
    if (receivedDirtyRef.current) return;
    setAmountReceived(total > 0 ? total.toFixed(2) : '');
  }, [total]);

  useEffect(() => {
    if (paymentMethod !== 'cash' && total > 0) {
      receivedDirtyRef.current = false;
      setAmountReceived(total.toFixed(2));
    }
  }, [paymentMethod, total]);

  const saveBill = async (managerOverridePin?: string) => {
    if (checkingOutRef.current) return;
    const effectivePin = managerOverridePin || checkoutPinRef.current;
    const hasOverrideLines = cart.some((line) => line.expiryOverride || line.batchFefoBypass);
    if (cart.length === 0) {
      toast({ title: 'Bill is empty', variant: 'destructive' });
      return;
    }
    if (cart.some((item) => !Number.isFinite(item.sellingPrice) || item.sellingPrice < 0)) {
      toast({
        title: 'Invalid rate on a line',
        description: 'Enter a rate on every line (blank is not allowed).',
        variant: 'destructive',
      });
      return;
    }
    if (discountValue > subtotal + 0.001) {
      toast({ title: 'Discount cannot exceed subtotal', variant: 'destructive' });
      return;
    }
    if (paymentMethod === 'credit' && !enableCustomers) {
      toast({
        title: 'Credit sales need Customer master',
        description: 'Turn on Customer master in Settings, or use cash / card / bank.',
        variant: 'destructive',
      });
      return;
    }
    if (paymentMethod === 'credit' && selectedCustomer === 'walk-in') {
      toast({
        title: 'Select a customer',
        description: 'Credit sales need a customer on the bill.',
        variant: 'destructive',
      });
      return;
    }
    if (paymentMethod === 'credit' && selectedCustomerObj) {
      const limit = Number(selectedCustomerObj.creditLimit) || 0;
      if (limit > 0) {
        const due = Number(selectedCustomerObj.due) || 0;
        const projected = Math.round((due + total) * 100) / 100;
        if (projected > limit + 0.001) {
          toast({
            title: 'Credit limit exceeded',
            description: `${selectedCustomerObj.name}: due ${formatMoney(due)} + bill ${formatMoney(total)} > limit ${formatMoney(limit)}.`,
            variant: 'destructive',
          });
          return;
        }
      }
    }
    if (paymentMethod === 'cash' && receivedValue + 0.001 < total) {
      toast({
        title: 'Amount received is short',
        description: `Need at least ${formatMoney(total)}`,
        variant: 'destructive',
      });
      return;
    }
    if (dayClosed) {
      if (!isAdmin) {
        toast({
          title: 'Day already closed',
          description: 'Saving is blocked until an admin reopens Day Close.',
          variant: 'destructive',
        });
        return;
      }
      toast({
        title: 'Day already closed',
        description: 'Sale will still save — reopen the day from Day Close if needed.',
      });
    }

    const blockedLines = findBlockedCartLines(cart, resolveProductById, showBatchExpiry, todayKey());
    if (blockedLines.length > 0 || hasOverrideLines) {
      if (managerPinConfigured && !effectivePin && !isAdmin) {
        setCheckoutOverrideOpen(true);
        return;
      }
      if (blockedLines.length > 0 && !managerPinConfigured && !isAdmin) {
        const first = blockedLines[0];
        toast({
          title: posExpiryBlockTitle(first.blockReason),
          description: posExpiryBlockMessage(first.productName, first.expiryDate, first.blockReason),
          variant: 'destructive',
        });
        return;
      }
      if (hasOverrideLines && !managerPinConfigured && !isAdmin && !effectivePin) {
        toast({
          title: 'Manager PIN required',
          description: 'Non-FEFO batch sale needs a manager override PIN.',
          variant: 'destructive',
        });
        return;
      }
    }

    checkingOutRef.current = true;
    setCheckingOut(true);
    try {
      const netTotal = total;
      const netProfit = profit;
      const change = Math.max(0, changeDue);
      const invoiceSalesman = confirmedSalesmanRef.current || salesmanName || undefined;
      const invoiceItems = toInvoiceItems(cart);
      const notes = remarks.trim() || undefined;
      const tender = buildSingleTenderAmounts(paymentMethod, netTotal, receivedValue);

      if (editingInvoiceId) {
        const data = (await api.updateInvoice(editingInvoiceId, {
          customerId: selectedCustomer !== 'walk-in' ? selectedCustomer : undefined,
          customerName,
          items: invoiceItems,
          subtotal,
          discount: discountValue,
          tax: taxAmount,
          total: netTotal,
          profit: netProfit,
          paymentMethod,
          ...tender,
          salesman: invoiceSalesman,
          notes,
          managerOverridePin: effectivePin,
        })) as Invoice & { products?: Product[] };
        checkoutPinRef.current = undefined;
        confirmedSalesmanRef.current = undefined;
        const invoiceNumber = data.invoiceNumber || editingInvoiceNumber || '';
        if (Array.isArray(data.products) && data.products.length) {
          mergeProducts(data.products, { overwriteStock: true });
        }
        invalidateBatchCache(invoiceItems.map((i) => i.productId));
        await ensureLoaded(['customers'], true);
        clearBill();
        setEditingInvoiceId(null);
        setEditingInvoiceNumber(null);
        toast({
          title: `Updated ${invoiceNumber}`,
          description: 'Bill modified — stock adjusted',
        });
        searchRef.current?.focus();
        return;
      }

      const {
        invoiceNumber,
        id,
        items: savedItems,
        fbrInvoiceNumber,
        fbrStatus,
        fbrLastError,
      } = await addInvoice({
        customerId: selectedCustomer !== 'walk-in' ? selectedCustomer : undefined,
        customerName,
        items: invoiceItems,
        subtotal,
        discount: discountValue,
        tax: taxAmount,
        total: netTotal,
        profit: netProfit,
        ...tender,
        salesman: invoiceSalesman,
        notes,
        managerOverridePin: effectivePin,
      });

      checkoutPinRef.current = undefined;
      confirmedSalesmanRef.current = undefined;

      const invoiceForPrint: Invoice = {
        id,
        invoiceNumber,
        customerId: selectedCustomer !== 'walk-in' ? selectedCustomer : undefined,
        customerName,
        items: savedItems?.length ? savedItems : invoiceItems,
        subtotal,
        discount: discountValue,
        tax: taxAmount,
        total: netTotal,
        profit: netProfit,
        ...tender,
        salesman: invoiceSalesman,
        createdByName: salesmanName || undefined,
        createdAt: new Date().toISOString(),
        notes,
        fbrInvoiceNumber,
        fbrStatus,
        fbrLastError,
      };

      saveLastInvoice(invoiceForPrint);
      setLastInvoice(invoiceForPrint);
      invalidateBatchCache(invoiceItems.map((i) => i.productId));
      const quoteIdToConvert = sellingQuoteId;
      clearBill();

      if (quoteIdToConvert) {
        try {
          await api.updateQuotation(quoteIdToConvert, {
            status: 'converted',
            convertedInvoiceId: id,
          });
        } catch (linkErr) {
          toast({
            title: `Saved ${invoiceNumber}`,
            description: getErrorMessage(linkErr, 'Sale saved — quote still open. Convert it from Quotations.'),
            variant: 'destructive',
          });
        }
      }

      if (savePrintRef.current) {
        if (!settingsReady) {
          toast({
            title: 'Bill saved — print skipped',
            description: 'Shop settings not loaded yet. Reprint from Sales when ready.',
            variant: 'destructive',
          });
        } else {
          const printed = await printThermalReceipt(invoiceForPrint, settings, logoUrl);
          if (!printed.ok) {
            toast({
              title: 'Print blocked',
              description: printed.error || 'Bill saved. Allow pop-ups to print receipts.',
              variant: 'destructive',
            });
          } else if (printed.usedDialogFallback) {
            toast({
              title: 'Direct print failed',
              description: printed.error || 'Opened the system print dialog instead.',
              variant: 'destructive',
            });
          }
        }
      }

      const fbrNeedsAttention =
        fbrStatus === 'pending' || fbrStatus === 'failed';
      toast({
        title: `Saved ${invoiceNumber}`,
        description:
          fbrStatus === 'submitted' && fbrInvoiceNumber
            ? `FBR ${fbrInvoiceNumber}${
                change > 0 ? ` · Change: ${formatMoney(change)}` : ''
              }`
            : change > 0
              ? `Change: ${formatMoney(change)} · Ready for next bill`
              : 'Ready for next bill',
      });
      if (fbrNeedsAttention) {
        toast({
          title: 'Sale saved — FBR not submitted',
          description:
            fbrLastError ||
            'Bill is local. Open Sales → filter “Needs retry” to post to FBR.',
          variant: 'destructive',
        });
      }
      searchRef.current?.focus();
    } catch (error) {
      toast({
        title: 'Failed to save bill',
        description: error instanceof Error ? error.message : undefined,
        variant: 'destructive',
      });
    } finally {
      savePrintRef.current = false;
      checkingOutRef.current = false;
      setCheckingOut(false);
    }
  };

  const proceedToSave = () => {
    if (confirmCashierOnBill) {
      setCashierConfirmOpen(true);
      return;
    }
    confirmedSalesmanRef.current = undefined;
    void saveBill();
  };

  const requestSaveBill = (withPrint = false) => {
    if (checkingOutRef.current) return;
    if (cart.length === 0) {
      toast({ title: 'Bill is empty', variant: 'destructive' });
      return;
    }
    savePrintRef.current = withPrint;
    if (paymentMethod !== 'cash') {
      setConfirmPayOpen(true);
      return;
    }
    proceedToSave();
  };

  const handleReprintLast = async () => {
    const inv = lastInvoice || loadLastInvoice();
    if (!inv) {
      toast({ title: 'No last bill to reprint', variant: 'destructive' });
      return;
    }
    setLastInvoice(inv);
    const printed = await printThermalReceipt(inv, settings, logoUrl, { reprint: true });
    if (!printed.ok) {
      toast({
        title: 'Print blocked',
        description: printed.error || 'Allow pop-ups for this app, then try again.',
        variant: 'destructive',
      });
      return;
    }
    if (printed.usedDialogFallback) {
      toast({
        title: 'Direct print failed',
        description: printed.error || 'Opened the system print dialog instead.',
        variant: 'destructive',
      });
    }
    toast({ title: `Reprinted ${inv.invoiceNumber}` });
  };

  const handleDuplicateLast = async () => {
    const inv = lastInvoice || loadLastInvoice();
    if (!inv?.items?.length) {
      toast({ title: 'No last bill to duplicate', variant: 'destructive' });
      return;
    }
    if (cart.length > 0) {
      toast({
        title: 'Clear or save current bill first',
        variant: 'destructive',
      });
      return;
    }
    setLastInvoice(inv);
    const lines: CartLine[] = inv.items.map((item) => {
      const batchId = item.batchId || item.batchAllocations?.[0]?.batchId;
      return {
        ...item,
        lineId: newCartLineId(),
        rateLocked: true,
        ...(batchId
          ? {
              batchId,
              selectedBatchId: batchId,
              selectedBatchNo: item.batchAllocations?.[0]?.batchNo,
              lineExpiryDate: item.batchAllocations?.[0]?.expiryDate || undefined,
            }
          : {}),
      };
    });
    await ensureBatchesForLines(lines);
    const blockedLines = findBlockedCartLines(lines, resolveProductById, showBatchExpiry, todayKey());
    const blockedKeys = new Set(
      blockedLines.map((l) => l.lineId || `${l.productId}|${l.selectedBatchId || l.batchId || ''}`)
    );
    const safeLines = blockedKeys.size
      ? lines.filter(
          (l) => !blockedKeys.has(l.lineId || `${l.productId}|${l.selectedBatchId || l.batchId || ''}`)
        )
      : lines;
    if (safeLines.length === 0) {
      toast({
        title: 'Cannot duplicate bill',
        description: 'Every line is expired or missing expiry date.',
        variant: 'destructive',
      });
      return;
    }
    setCart(hydrateLineDiscounts(safeLines, inv.discount || 0, discountMode, canApplyDiscount));
    if (inv.customerId) {
      setSelectedCustomer(inv.customerId);
      const found = customers.find((c) => c.id === inv.customerId) || null;
      setPickedCustomer(found);
      setGuestName('');
      setGuestPhone('');
    } else {
      setSelectedCustomer('walk-in');
      setPickedCustomer(null);
      if (inv.customerName && inv.customerName !== 'Walk-in Customer') {
        setGuestName(inv.customerName);
      } else {
        setGuestName('');
      }
      setGuestPhone('');
    }
    setRemarks('');
    setPaymentMethod('cash');
    setAmountReceived('');
    receivedDirtyRef.current = false;
    toast({
      title: `Duplicated ${inv.invoiceNumber}`,
        description:
          blockedLines.length > 0
            ? `${blockedLines.length} blocked line(s) skipped (expired or no expiry)`
            : 'Review items, then save as a new sale',
    });
    searchRef.current?.focus();
  };

  useEffect(() => {
    if (!quoteQueryId) {
      quoteLoadRef.current = null;
      return;
    }
    const loadKey = `${quoteQueryId}:${quoteSellMode ? 'sell' : 'edit'}`;
    if (quoteLoadRef.current === loadKey) return;

    const dropQuoteParams = () => {
      const next = new URLSearchParams(searchParams);
      next.delete('quote');
      next.delete('sell');
      setSearchParams(next, { replace: true });
    };

    if (cart.length > 0) {
      toast({
        title: 'Clear or save current bill first',
        description: 'Then open the quotation again from Quotations.',
        variant: 'destructive',
      });
      dropQuoteParams();
      return;
    }
    if (quoteSellMode ? !canConvertQuotation : !canEditQuotation) {
      toast({
        title: 'Permission denied',
        description: quoteSellMode ? 'Cannot convert quotations.' : 'Cannot edit quotations.',
        variant: 'destructive',
      });
      dropQuoteParams();
      return;
    }
    quoteLoadRef.current = loadKey;
    let cancelled = false;
    void (async () => {
      try {
        const raw = (await api.getQuotation(quoteQueryId)) as Quotation;
        if (cancelled) return;
        if (!raw?.id || !raw.items?.length) {
          toast({ title: 'Quotation not found', variant: 'destructive' });
          return;
        }
        if (raw.status !== 'open') {
          toast({
            title: quoteSellMode ? 'Only open quotes can be converted' : 'Only open quotes can be edited',
            variant: 'destructive',
          });
          return;
        }
        const lines = quotationItemsToCartLines(raw.items, {
          resolveProduct: resolveProductById,
          resolveBatch: resolveCartBatch,
          newLineId: newCartLineId,
        });
        setCart(hydrateLineDiscounts(lines, raw.discount || 0, discountMode, canApplyDiscount));
        if (quoteSellMode) {
          setSellingQuoteId(raw.id);
          setSellingQuoteNumber(raw.quotationNumber);
          setEditingQuoteId(null);
          setEditingQuoteNumber(null);
        } else {
          setEditingQuoteId(raw.id);
          setEditingQuoteNumber(raw.quotationNumber);
          setSellingQuoteId(null);
          setSellingQuoteNumber(null);
        }
        if (raw.customerId) {
          setSelectedCustomer(raw.customerId);
          setPickedCustomer(customers.find((c) => c.id === raw.customerId) || null);
          setGuestName('');
        } else {
          setSelectedCustomer('walk-in');
          setPickedCustomer(null);
          const name = (raw.customerName || '').trim();
          setGuestName(
            name && name !== 'Walk-in' && name !== 'Walk-in Customer' ? name : ''
          );
        }
        const notes = stripSaleNoteMeta(raw.notes).trim();
        setRemarks(notes);
        setPaymentMethod('cash');
        setAmountReceived('');
        receivedDirtyRef.current = false;
        toast({
          title: quoteSellMode ? `Convert ${raw.quotationNumber}` : `Opened ${raw.quotationNumber}`,
          description: quoteSellMode
            ? 'Review the bill, then Save Bill (F9) to convert'
            : 'F9 updates this quotation',
        });
      } catch (err) {
        toast({
          title: 'Could not open quotation',
          description: getErrorMessage(err),
          variant: 'destructive',
        });
      } finally {
        dropQuoteParams();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteQueryId, quoteSellMode]);

  useEffect(() => {
    if (!invoiceQueryId) {
      invoiceLoadRef.current = null;
      return;
    }
    if (invoiceLoadRef.current === invoiceQueryId) return;

    const dropInvoiceParams = () => {
      const next = new URLSearchParams(searchParams);
      next.delete('invoice');
      setSearchParams(next, { replace: true });
    };

    if (cart.length > 0) {
      toast({
        title: 'Clear or save current bill first',
        description: 'Then open the invoice again from Sales.',
        variant: 'destructive',
      });
      dropInvoiceParams();
      return;
    }
    if (!canEditInvoice) {
      toast({ title: 'Permission denied', description: 'Cannot modify invoices.', variant: 'destructive' });
      dropInvoiceParams();
      return;
    }
    invoiceLoadRef.current = invoiceQueryId;
    let cancelled = false;
    void (async () => {
      try {
        const raw = (await api.getInvoice(invoiceQueryId)) as Invoice;
        if (cancelled) return;
        if (!raw?.id || !raw.items?.length) {
          toast({ title: 'Invoice not found', variant: 'destructive' });
          return;
        }
        if ((raw.returnCount || 0) > 0) {
          toast({
            title: 'Cannot modify',
            description: 'Delete linked return(s) first.',
            variant: 'destructive',
          });
          return;
        }
        const lines: CartLine[] = raw.items.map((item) => {
          const batchId = item.batchId || item.batchAllocations?.[0]?.batchId;
          return {
            productId: item.productId,
            productName: item.productName,
            quantity: item.quantity,
            sellingPrice: item.sellingPrice,
            costPrice: Number(item.costPrice) || 0,
            total: item.total,
            discount: item.discount,
            discountPercent: item.discountPercent,
            saleUnit: item.saleUnit,
            unitsPerPack: item.unitsPerPack,
            lineId: item.lineId || newCartLineId(),
            rateLocked: true,
            ...(batchId
              ? {
                  batchId,
                  selectedBatchId: batchId,
                  selectedBatchNo: item.batchAllocations?.[0]?.batchNo,
                  lineExpiryDate: item.batchAllocations?.[0]?.expiryDate || undefined,
                }
              : {}),
            ...(item.taxRatePercent != null ? { taxRatePercent: item.taxRatePercent } : {}),
          };
        });
        await ensureBatchesForLines(lines);
        setCart(hydrateLineDiscounts(lines, raw.discount || 0, discountMode, canApplyDiscount));
        setEditingInvoiceId(raw.id);
        setEditingInvoiceNumber(raw.invoiceNumber);
        setEditingQuoteId(null);
        setEditingQuoteNumber(null);
        setSellingQuoteId(null);
        setSellingQuoteNumber(null);
        if (raw.customerId) {
          setSelectedCustomer(raw.customerId);
          setPickedCustomer(customers.find((c) => c.id === raw.customerId) || null);
          setGuestName('');
        } else {
          setSelectedCustomer('walk-in');
          setPickedCustomer(null);
          const name = (raw.customerName || '').trim();
          setGuestName(
            name && name !== 'Walk-in' && name !== 'Walk-in Customer' ? name : ''
          );
        }
        const notes = stripSaleNoteMeta(raw.notes).trim();
        setRemarks(notes);
        setPaymentMethod((raw.paymentMethod as PaymentMethod) || 'cash');
        setAmountReceived(String(raw.cashAmount ?? raw.total ?? ''));
        receivedDirtyRef.current = true;
        toast({
          title: `Modify ${raw.invoiceNumber}`,
          description: 'F9 saves changes to this bill (stock will adjust)',
        });
      } catch (err) {
        toast({
          title: 'Could not open invoice',
          description: getErrorMessage(err),
          variant: 'destructive',
        });
      } finally {
        dropInvoiceParams();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoiceQueryId]);

  const handleHoldBill = async () => {
    if (holdingRef.current || checkingOutRef.current) return;
    if (cart.length === 0) {
      toast({ title: 'Nothing to hold', variant: 'destructive' });
      return;
    }
    if (editingInvoiceId) {
      toast({
        title: 'Finish or cancel invoice edit first',
        description: 'Holding a bill while modifying an invoice would abandon the edit.',
        variant: 'destructive',
      });
      return;
    }
    // Prefer typed hold label; else customer name — never block with window.prompt
    const label = holdLabel.trim() || (customerName !== 'Walk-in Customer' ? customerName : '');
    holdingRef.current = true;
    try {
      await api.createHeldBill({
        customerId: selectedCustomer,
        customerName,
        items: cart,
        discount: discountValue,
        priceMode,
        subtotal,
        label: label || undefined,
        salesman: salesmanName || undefined,
      });
      await refreshHeldBills();
      toast({ title: 'Bill held', description: `${cart.length} items parked. Use F6 to recall.` });
      clearBill();
    } catch (err) {
      toast({
        title: 'Failed to hold bill',
        description: getErrorMessage(err, 'Try again'),
        variant: 'destructive',
      });
    } finally {
      holdingRef.current = false;
    }
  };

  const handleSaveQuotation = async () => {
    if (quotingRef.current || checkingOutRef.current || holdingRef.current) return;
    if (sellingQuoteId) {
      toast({
        title: 'This quote is ready to sell',
        description: 'Use Save Bill (F9) to convert. Clear the bill first to create a new quote.',
      });
      return;
    }
    const updating = Boolean(editingQuoteId);
    if (!enableQuotations) return;
    if (updating ? !canEditQuotation : !canCreateQuotation) return;
    if (cart.length === 0) {
      toast({ title: 'Nothing to quote', variant: 'destructive' });
      return;
    }
    if (cart.some((item) => !Number.isFinite(item.sellingPrice) || item.sellingPrice < 0)) {
      toast({
        title: 'Invalid rate on a line',
        description: 'Enter a rate on every line (blank is not allowed).',
        variant: 'destructive',
      });
      return;
    }
    if (discountValue > subtotal + 0.001) {
      toast({ title: 'Discount cannot exceed subtotal', variant: 'destructive' });
      return;
    }

    quotingRef.current = true;
    setQuoting(true);
    try {
      const payload = {
        customerId: selectedCustomer !== 'walk-in' ? selectedCustomer : undefined,
        customerName,
        items: toQuotationItems(cart),
        subtotal,
        discount: discountValue,
        tax: taxAmount,
        total,
        notes: remarks.trim() || undefined,
      };
      const saved = updating
        ? await api.updateQuotation(editingQuoteId as string, payload)
        : await api.createQuotation(payload);
      const number =
        (saved as { quotationNumber?: string })?.quotationNumber || editingQuoteNumber;
      const id = (saved as { id?: string })?.id || editingQuoteId;
      toast({
        title: number ? `Quotation ${number}` : updating ? 'Quotation updated' : 'Quotation saved',
        description: 'Unpaid estimate — print or convert from Quotations.',
      });
      clearBill();
      if (id) navigate(`/quotations?id=${encodeURIComponent(id)}`);
      else navigate('/quotations');
    } catch (err) {
      toast({
        title: updating ? 'Quote update failed' : 'Quote save failed',
        description: getErrorMessage(err, 'Try again'),
        variant: 'destructive',
      });
    } finally {
      quotingRef.current = false;
      setQuoting(false);
    }
  };

  const handleRecall = async (bill: HeldBill) => {
    if (cart.length > 0) {
      toast({
        title: 'Clear or save current bill first',
        variant: 'destructive',
      });
      return;
    }
    try {
      await ensureBatchesForLines(bill.items || []);
      let qtyClamped = 0;
      const recalled: CartLine[] = (bill.items || []).map((item) => {
          const product =
            products.find((p) => p.id === item.productId) ||
            lookupProducts.find((p) => p.id === item.productId);
          const pack = product ? getPack(product) : null;
          let saleUnit =
            item.saleUnit || (product && pack && pack > 1 ? defaultSaleUnit(product) : 'loose');
          const rateLocked = Boolean(item.rateLocked);
          let sellingPrice = Number(item.sellingPrice) || 0;
          let quantity = Number(item.quantity) || 0;
          const batchId = item.selectedBatchId || item.batchId;
          // Model B: always sell in pieces — convert legacy strip lines.
          if (product && pack && pack > 1 && saleUnit === 'strip') {
            quantity = Math.round(quantity * pack * 100) / 100;
            saleUnit = 'loose';
            if (!rateLocked) {
              const stripCatalog = getUnitPrice(product, bill.priceMode);
              sellingPrice = unitPriceForSale(stripCatalog, 'loose', pack);
            } else {
              sellingPrice = Math.round((sellingPrice / pack) * 10000) / 10000;
            }
          } else if (product && !rateLocked) {
            const stripCatalog = getUnitPrice(product, bill.priceMode);
            sellingPrice = unitPriceForSale(stripCatalog, saleUnit, pack);
          }
          if (product) {
            const stockCap = stockCapForLine(
              product,
              resolveCartBatch(item.productId, batchId),
              pack
            );
            const maxQ = maxQtyForSaleUnit(stockCap, saleUnit === 'loose' ? 'loose' : 'strip', pack);
            if (quantity > maxQ + 0.001) {
              quantity = Math.max(minLineQty(saleUnit, pack), maxQ);
              qtyClamped += 1;
            }
          }
          const total = Math.round(quantity * sellingPrice * 100) / 100;
          return {
            ...item,
            saleUnit,
            sellingPrice,
            quantity,
            total,
            rateLocked,
            lineId: item.lineId || newCartLineId(),
            ...(batchId ? { batchId, selectedBatchId: batchId } : {}),
          };
        });
      const blockedLines = findBlockedCartLines(recalled, resolveProductById, showBatchExpiry, todayKey());
      const blockedKeys = new Set(
        blockedLines.map((l) => l.lineId || `${l.productId}|${l.selectedBatchId || l.batchId || ''}`)
      );
      const safeLines = blockedKeys.size
        ? recalled.filter(
            (l) => !blockedKeys.has(l.lineId || `${l.productId}|${l.selectedBatchId || l.batchId || ''}`)
          )
        : recalled;
      if (safeLines.length === 0) {
        toast({
          title: 'Cannot recall bill',
          description: 'Held bill had only expired or no-expiry items. Hold kept.',
          variant: 'destructive',
        });
        return;
      }
      // Delete hold only after we can apply the cart (avoid data loss on blocked recall).
      await api.deleteHeldBill(bill.id);
      setCart(
        hydrateLineDiscounts(safeLines, bill.discount || 0, discountMode, canApplyDiscount)
      );
      const cid = bill.customerId || 'walk-in';
      setSelectedCustomer(cid);
      if (cid !== 'walk-in') {
        setPickedCustomer(
          customers.find((c) => c.id === cid) || {
            id: cid,
            name: bill.customerName || 'Customer',
            phone: '',
            createdAt: '',
            updatedAt: '',
          }
        );
        setGuestName('');
        setGuestPhone('');
      } else {
        setPickedCustomer(null);
        const gn = (bill.customerName || '').trim();
        if (gn && gn !== 'Walk-in Customer') {
          setGuestName(gn);
        } else {
          setGuestName('');
        }
        setGuestPhone('');
      }
      setPriceMode(bill.priceMode);
      setHoldLabel(bill.label || '');
      await refreshHeldBills();
      setHeldOpen(false);
      const notes = [
        blockedLines.length > 0
          ? `${blockedLines.length} blocked line(s) removed (expired or no expiry)`
          : '',
        qtyClamped > 0 ? `${qtyClamped} line(s) qty reduced to available stock` : '',
      ].filter(Boolean);
      toast({
        title: 'Bill recalled',
        description: notes.length ? notes.join(' · ') : undefined,
      });
      searchRef.current?.focus();
    } catch (err) {
      toast({
        title: 'Failed to recall bill',
        description: getErrorMessage(err, 'Try again'),
        variant: 'destructive',
      });
    }
  };

  const handleDeleteHeld = async (id: string) => {
    try {
      await api.deleteHeldBill(id);
      await refreshHeldBills();
    } catch (err) {
      toast({
        title: 'Failed to delete held bill',
        description: getErrorMessage(err, 'Try again'),
        variant: 'destructive',
      });
    }
  };

  const handleRenameHeld = async (id: string, label: string) => {
    try {
      await api.renameHeldBill(id, label);
      await refreshHeldBills();
    } catch (err) {
      toast({
        title: 'Failed to rename',
        description: getErrorMessage(err, 'Try again'),
        variant: 'destructive',
      });
    }
  };

  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Shift+V = invoice margin / P&L peek (works even while typing)
      if (e.shiftKey && (e.key === 'V' || e.key === 'v')) {
        e.preventDefault();
        openMarginPeek();
        return;
      }

      // Escape closes light overlays first
      if (e.key === 'Escape') {
        if (customerOpen) {
          e.preventDefault();
          setCustomerOpen(false);
          searchRef.current?.focus();
          return;
        }
        if (marginOpen) {
          e.preventDefault();
          setMarginOpen(false);
          return;
        }
      }

      if (heldOpen || customerDialog || marginOpen || customerOpen || cashierConfirmOpen) {
        return;
      }

      const tag = (e.target as HTMLElement)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const target = e.target as HTMLElement | null;
      const inSearch = target === searchRef.current;

      // From empty search: ↓ opens last cart line. (Typed search uses lookup ↑↓ on the input.)
      if (
        (inSearch || !inInput) &&
        e.key === 'ArrowDown' &&
        cartLineKeys.length > 0 &&
        !(inSearch && searchTerm.trim()) &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey
      ) {
        e.preventDefault();
        const lastKey = cartLineKeys[cartLineKeys.length - 1];
        setActiveLineId(lastKey);
        focusPosCartCell(lastKey, 'qty');
        return;
      }

      // F2 always returns to item search (cashier home key)
      if (e.key === 'F2') {
        e.preventDefault();
        focusSearchHome();
        return;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        if (enableCustomers) openNewCustomer();
        return;
      }
      if (e.key === 'F4') {
        e.preventDefault();
        void handleSaveQuotation();
        return;
      }
      if (e.key === 'F5') {
        e.preventDefault();
        void handleHoldBill();
        return;
      }
      if (e.key === 'F6') {
        e.preventDefault();
        void refreshHeldBills();
        setHeldOpen(true);
        return;
      }
      if (e.key === 'F7') {
        e.preventDefault();
        if (!enableCustomers) {
          document.getElementById('pos-bill-name')?.focus();
          return;
        }
        setCustomerOpen(true);
        return;
      }
      // Destructive / save: still work from Received field; skip while editing cart line qty/rate
      if (e.key === 'F8') {
        e.preventDefault();
        clearBill();
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        if (editingQuoteId) void handleSaveQuotation();
        else requestSaveBill(false);
        return;
      }
      if (e.key === 'F10') {
        e.preventDefault();
        if (!editingQuoteId) requestSaveBill(true);
        return;
      }
      if (e.key === 'F11') {
        e.preventDefault();
        void handleReprintLast();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D')) {
        e.preventDefault();
        void handleDuplicateLast();
        return;
      }
      if (e.key === 'Delete' && !inInput && activeLineId) {
        e.preventDefault();
        removeFromCart(activeLineId);
      }
      if (pharmacyUx && (e.ctrlKey || e.metaKey) && e.key === 'g') {
        e.preventDefault();
        setGenericOnly((v) => !v);
      }
      if (pharmacyUx && (e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'd' || e.key === 'D')) {
        e.preventDefault();
        duplicateActiveLine();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    heldOpen,
    customerDialog,
    customerOpen,
    marginOpen,
    confirmPayOpen,
    cashierConfirmOpen,
    activeLineId,
    cart,
    cartLineKeys,
    focusSearchHome,
    searchTerm,
    discountValue,
    subtotal,
    selectedCustomer,
    priceMode,
    canViewProfit,
    amountReceived,
    remarks,
    checkingOut,
    holdLabel,
    lastInvoice,
    paymentMethod,
    enableCustomers,
    guestName,
    enableQuotations,
    canCreateQuotation,
    canEditQuotation,
    editingQuoteId,
    sellingQuoteId,
    quoting,
  ]);

  const shopTime = new Date(nowTick).toLocaleString(undefined, {
    timeZone: timezone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  if (posLoading && customers.length === 0 && lookupLoading && lookupProducts.length === 0) {
    return (
      <PageShell fillViewport className="flex flex-col items-center justify-center gap-3 !p-6">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">Loading POS...</p>
      </PageShell>
    );
  }

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title={
          pharmacyUx ? 'Pharmacy Sale' : 'Sale Invoice'
        }
        icon={ShoppingCart}
        subtitle={shopTime}
        notice={
          sellingQuoteNumber ? (
            <p className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
              <FileText className="h-3 w-3" />
              Converting {sellingQuoteNumber} — Save Bill (F9) creates the sale
            </p>
          ) : editingInvoiceNumber ? (
            <p className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
              <FileText className="h-3 w-3" />
              Modifying {editingInvoiceNumber} — F9 saves changes to this bill
            </p>
          ) : editingQuoteNumber ? (
            <p className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
              <FileText className="h-3 w-3" />
              Editing {editingQuoteNumber} — F9 updates the quote
            </p>
          ) : dayClosed ? (
            <p className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
              <AlertTriangle className="h-3 w-3" />
              Today is closed — sales still allowed; reopen from Day Close if correcting.
            </p>
          ) : undefined
        }
        actions={
          <>
          <SyncStatusBadge />
          <InventoryAlertMenu
            products={products}
            lowStockThreshold={taxTpl.lowStockThreshold}
            expiryWarnDays={taxTpl.expiryWarnDays}
            trackExpiry={showBatchExpiry}
            shopTodayKey={todayKey()}
          />
          {!pharmacyUx && (
            <div className="mr-0 flex items-center gap-0.5 rounded border p-0.5 sm:mr-1">
              <Button
                type="button"
                size="sm"
                variant={priceMode === 'retail' ? 'default' : 'ghost'}
                className="h-7 px-2 text-xs sm:px-2.5"
                onClick={() => setPriceMode('retail')}
              >
                Retail
              </Button>
              <Button
                type="button"
                size="sm"
                variant={priceMode === 'wholesale' ? 'default' : 'ghost'}
                className="h-7 px-2 text-xs sm:px-2.5"
                disabled={!canWholesale}
                title={!canWholesale ? 'Wholesale requires permission' : undefined}
                onClick={() => canWholesale && setPriceMode('wholesale')}
              >
                <span className="sm:hidden">WS</span>
                <span className="hidden sm:inline">Wholesale</span>
              </Button>
            </div>
          )}
          <Button type="button" size="sm" variant="outline" className="h-8 px-2 sm:px-3" onClick={clearBill}>
            <Eraser className="h-3.5 w-3.5 sm:mr-1" />
            <span className="hidden sm:inline">Clear Bill</span>
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-8 px-2 sm:px-3" onClick={handleHoldBill}>
            <PauseCircle className="h-3.5 w-3.5 sm:mr-1" />
            <span className="hidden sm:inline">Hold</span>
            {heldBills.length > 0 && (
              <Badge className="ml-1 h-4 px-1 text-[10px]">{heldBills.length}</Badge>
            )}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 px-2 sm:px-3"
            onClick={() => {
              void refreshHeldBills();
              setHeldOpen(true);
            }}
          >
            <ListOrdered className="h-3.5 w-3.5 sm:mr-1" />
            <span className="hidden sm:inline">Recall</span>
          </Button>
          </>
        }
      />

      {/* Scan + customer row */}
      <div className="grid shrink-0 grid-cols-1 gap-2 lg:grid-cols-[1.1fr_minmax(200px,1fr)_minmax(220px,1.15fr)]">
        <div className="space-y-1">
          <div className={cn('flex items-center gap-2', pharmacyUx && 'min-h-6')}>
            <Label className="text-[11px] font-semibold uppercase leading-none text-muted-foreground shrink-0">
              {pharmacyUx
                ? 'Generic / Brand / Barcode'
                : 'Item Code / Barcode / Name'}
            </Label>
            {pharmacyUx && (
              <Button
                type="button"
                size="sm"
                variant={genericOnly ? 'default' : 'outline'}
                className="h-6 px-2 text-[10px] font-semibold uppercase tracking-wide shrink-0"
                onClick={() => setGenericOnly((v) => !v)}
                title="Search generic/salt name only (Ctrl+G)"
              >
                Generic only
              </Button>
            )}
          </div>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 z-[1] h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  if (searchTerm.trim() && displayProducts.length > 0) {
                    setLookupCursor((i) => {
                      if (i < 0) return 0;
                      return Math.min(displayProducts.length - 1, i + 1);
                    });
                    return;
                  }
                  if (cartLineKeys.length > 0) {
                    const lastKey = cartLineKeys[cartLineKeys.length - 1];
                    setActiveLineId(lastKey);
                    focusPosCartCell(lastKey, 'qty');
                  }
                  return;
                }
                if (e.key === 'ArrowUp') {
                  if (searchTerm.trim() && displayProducts.length > 0) {
                    e.preventDefault();
                    setLookupCursor((i) => Math.max(0, (i < 0 ? 0 : i) - 1));
                  }
                  return;
                }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleScanAdd();
                }
              }}
              placeholder={pharmacySearchPlaceholder(pharmacyUx)}
              className="h-10 pl-9 font-medium pr-20"
              autoComplete="off"
            />
            {canCreateProduct && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="absolute right-1 top-1/2 z-[1] h-8 -translate-y-1/2 px-2 text-xs"
                onClick={() => setQuickNewOpen(true)}
                title="New item (catalog only)"
              >
                New
              </Button>
            )}
          </div>
        </div>
        <div className="min-w-0 space-y-1">
          {enableCustomers ? (
            <>
              <Label
                className={cn(
                  'block text-[11px] font-semibold uppercase leading-none text-muted-foreground',
                  pharmacyUx && 'flex min-h-6 items-center'
                )}
              >
                Customer (F7)
              </Label>
              <Popover
                open={customerOpen}
                onOpenChange={(open) => {
                  setCustomerOpen(open);
                  if (!open) setCustomerQuery('');
                }}
              >
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className={cn(
                      'h-10 w-full justify-between gap-2 px-2.5 font-normal',
                      (selectedCustomerObj || isGuestOnBill) && 'border-primary/40 bg-primary/[0.04]'
                    )}
                  >
                    <span className="min-w-0 flex-1 text-left">
                      {selectedCustomerObj ? (
                        <>
                          <span className="block truncate text-sm font-medium leading-tight">
                            {selectedCustomerObj.name}
                          </span>
                          <span className="block truncate text-[10px] text-muted-foreground leading-tight">
                            {[selectedCustomerObj.phone, selectedCustomerObj.address]
                              .filter(Boolean)
                              .join(' · ') || 'Saved · Customers'}
                          </span>
                        </>
                      ) : isGuestOnBill ? (
                        <>
                          <span className="block truncate text-sm font-medium leading-tight">
                            {guestName.trim()}
                          </span>
                          <span className="block truncate text-[10px] text-muted-foreground leading-tight">
                            {[guestPhone, 'This bill only'].filter(Boolean).join(' · ')}
                          </span>
                        </>
                      ) : (
                        <span className="text-sm text-muted-foreground">Walk-in Customer</span>
                      )}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[min(360px,calc(100vw-2rem))] p-0" align="start">
                  <div className="space-y-2 border-b p-2">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={customerQuery}
                        onChange={(e) => setCustomerQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter' || !customerQuery.trim()) return;
                          e.preventDefault();
                          if (filteredCustomers.length === 1) {
                            const c = filteredCustomers[0];
                            setSelectedCustomer(c.id);
                            setPickedCustomer(c);
                            setGuestName('');
                            setGuestPhone('');
                            setCustomerOpen(false);
                            setCustomerQuery('');
                            return;
                          }
                          if (filteredCustomers.length === 0) {
                            const pre = splitCustomerPrefill(customerQuery);
                            applyGuestOnBill({
                              name: pre.name || customerQuery.trim(),
                              phone: pre.phone || undefined,
                            });
                          }
                        }}
                        placeholder="Search saved… or type name for this bill"
                        className="h-9 pl-8"
                        autoFocus
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {customerQuery.trim() && (
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 text-xs font-semibold"
                          onClick={() => {
                            const pre = splitCustomerPrefill(customerQuery);
                            applyGuestOnBill({
                              name: pre.name || customerQuery.trim(),
                              phone: pre.phone || undefined,
                            });
                          }}
                        >
                          Use on this bill
                        </Button>
                      )}
                      {canCreateCustomer && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="h-7 text-xs"
                          onClick={() => {
                            setCustomerOpen(false);
                            openNewCustomer();
                          }}
                        >
                          <UserPlus className="mr-1 h-3 w-3" />
                          New (F3)
                        </Button>
                      )}
                      {canEditCustomer && selectedCustomerObj && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => {
                            setCustomerOpen(false);
                            openEditCustomer();
                          }}
                        >
                          <UserPen className="mr-1 h-3 w-3" />
                          Edit
                        </Button>
                      )}
                      {(selectedCustomerObj || isGuestOnBill) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="ml-auto h-7 text-xs"
                          onClick={() => {
                            setSelectedCustomer('walk-in');
                            setPickedCustomer(null);
                            setGuestName('');
                            setGuestPhone('');
                            setCustomerQuery('');
                            setCustomerOpen(false);
                          }}
                        >
                          Clear → Walk-in
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="max-h-64 overflow-auto py-1">
                    <button
                      type="button"
                      className={cn(
                        'w-full px-3 py-2 text-left text-sm hover:bg-primary/10',
                        selectedCustomer === 'walk-in' && !isGuestOnBill && 'bg-primary/10 font-medium'
                      )}
                      onClick={() => {
                        setSelectedCustomer('walk-in');
                        setPickedCustomer(null);
                        setGuestName('');
                        setGuestPhone('');
                        setCustomerOpen(false);
                        setCustomerQuery('');
                      }}
                    >
                      Walk-in Customer
                      <span className="block text-[10px] font-normal text-muted-foreground">
                        No name on bill
                      </span>
                    </button>
                    {filteredCustomers.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className={cn(
                          'w-full border-t border-border/50 px-3 py-2 text-left text-sm hover:bg-primary/10',
                          selectedCustomer === c.id && 'bg-primary/10 font-medium'
                        )}
                        onClick={() => {
                          setSelectedCustomer(c.id);
                          setPickedCustomer(c);
                          setGuestName('');
                          setGuestPhone('');
                          setCustomerOpen(false);
                          setCustomerQuery('');
                        }}
                      >
                        <span className="block truncate">{c.name}</span>
                        <span className="flex items-center gap-1 text-[10px] font-normal text-muted-foreground">
                          <Phone className="h-2.5 w-2.5 shrink-0" />
                          <span className="truncate">
                            {[c.phone || '—', c.address].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                      </button>
                    ))}
                    {filteredCustomers.length === 0 && customerQuery.trim() && (
                      <p className="border-t px-3 py-3 text-center text-xs text-muted-foreground">
                        No match — use on this bill, or New (F3) to save
                      </p>
                    )}
                  </div>
                </PopoverContent>
              </Popover>
            </>
          ) : (
            <div className="min-w-0 space-y-1">
              <Label
                htmlFor="pos-bill-name"
                className={cn(
                  'block text-[11px] font-semibold uppercase leading-none text-muted-foreground',
                  pharmacyUx && 'flex min-h-6 items-center'
                )}
              >
                Name on bill (F7)
              </Label>
              <Input
                id="pos-bill-name"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Walk-in Customer"
                className="h-10"
                autoComplete="off"
              />
            </div>
          )}
        </div>
        <div className="space-y-1 min-w-0 lg:min-w-[220px]">
          <Label
            className={cn(
              'block text-[11px] font-semibold uppercase leading-none text-muted-foreground',
              pharmacyUx && 'flex min-h-6 items-center'
            )}
          >
            Hold label
          </Label>
          <Input
            ref={holdLabelRef}
            value={holdLabel}
            onChange={(e) => setHoldLabel(e.target.value)}
            placeholder="Optional · F5 holds"
            className="h-10 w-full"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleHoldBill();
              }
            }}
          />
        </div>
      </div>

      {/* Bill + items */}
      <div className="grid min-h-0 flex-1 gap-2 lg:grid-cols-[1.65fr_minmax(0,0.8fr)]">
        <div className="flex min-h-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="flex items-center justify-between border-b bg-muted/50 px-3 py-1.5 gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Bill Detail
            </span>
            {cart.length > 0 && (
              <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-normal tabular-nums">
                {cart.length} line{cart.length === 1 ? '' : 's'} · {totalQty} qty
              </Badge>
            )}
          </div>

          <div className="app-h-scroll min-h-0 flex-1">
            <Table
              className={cn(
                'min-w-[520px]',
                showBatchExpiry && 'min-w-[700px]',
                canApplyDiscount && 'min-w-[760px]'
              )}
            >
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 w-10 text-xs">#</TableHead>
                  <TableHead className="h-8 text-xs">{pharmacyUx ? 'Medicine' : 'Item Name'}</TableHead>
                  <TableHead className="h-8 w-[72px] text-xs">Location</TableHead>
                  {showBatchExpiry && (
                    <TableHead className="h-8 w-[6.75rem] text-xs">Exp</TableHead>
                  )}
                  <TableHead className="h-8 w-[72px] text-center text-xs">Qty</TableHead>
                  <TableHead className="h-8 w-[88px] text-right text-xs">
                    {pharmacyUx ? 'MRP' : 'Rate'}
                  </TableHead>
                  {canApplyDiscount && (
                    <TableHead className="h-8 w-[64px] text-right text-xs">Disc%</TableHead>
                  )}
                  <TableHead className="h-8 w-[88px] text-right text-xs">Amount</TableHead>
                  <TableHead className="h-8 w-8" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {cart.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={
                        (showBatchExpiry ? 8 : 7) + (canApplyDiscount ? 1 : 0)
                      }
                      className="h-28 text-center text-sm text-muted-foreground"
                    >
                      {pharmacyUx ? 'Scan medicine or search by generic name' : 'Scan item to start sale'}
                    </TableCell>
                  </TableRow>
                ) : (
                  cart.map((item, index) => {
                    const lineKey = item.lineId || item.productId;
                    const lineProduct =
                      products.find((p) => p.id === item.productId) ||
                      lookupProducts.find((p) => p.id === item.productId);
                    const packQty = getPack(lineProduct);
                    const saleUnit = packQty && packQty > 1 ? 'loose' : item.saleUnit || 'strip';
                    const step = packQty ? qtyStep(saleUnit, packQty) : 1;
                    const expiryChip = showBatchExpiry
                      ? posExpiryChip(item.lineExpiryDate, formatDate, taxTpl.expiryWarnDays)
                      : null;
                    const location = String(lineProduct?.location || '').trim();
                    return (
                    <TableRow
                      key={lineKey}
                      onClick={() => setActiveLineId(lineKey)}
                      className={cn(
                        'cursor-pointer text-sm',
                        activeLineId === lineKey && 'bg-primary/10',
                        expiryChip?.status === 'soon' && 'bg-amber-500/[0.03]',
                        expiryChip?.status === 'expired' && 'bg-destructive/[0.03]'
                      )}
                    >
                      <TableCell className="py-1 text-xs text-muted-foreground">{index + 1}</TableCell>
                      <TableCell className="py-1 max-w-0">
                        <div className="flex items-start gap-1 min-w-0">
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-xs leading-tight truncate" title={item.productName}>
                              {pharmacyUx && lineProduct?.genericName ? (
                                <>
                                  <span className="text-primary">{lineProduct.genericName}</span>
                                  <span className="text-muted-foreground"> · </span>
                                  {item.productName}
                                </>
                              ) : (
                                item.productName
                              )}
                            </p>
                            {(lineProduct?.sku || item.selectedBatchNo) && (
                              <p className="text-[10px] text-muted-foreground font-mono truncate leading-tight">
                                {[lineProduct?.sku, item.selectedBatchNo]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            )}
                          </div>
                          {item.expiryOverride && (
                            <Badge
                              variant="outline"
                              className="shrink-0 text-[9px] h-4 px-1 border-amber-500 text-amber-700"
                            >
                              Ovr
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell
                        className="py-1 text-[10px] text-muted-foreground truncate"
                        title={location || undefined}
                      >
                        {location || '—'}
                      </TableCell>
                      {showBatchExpiry && (
                        <TableCell className="py-1 text-[10px] tabular-nums whitespace-nowrap">
                          <span className={cn('block leading-tight', expiryChip?.className)}>
                            <span className="block">{expiryChip?.dateLabel ?? '—'}</span>
                            {expiryChip?.daysLabel ? (
                              <span className="block">{expiryChip.daysLabel}</span>
                            ) : null}
                          </span>
                        </TableCell>
                      )}
                      <TableCell className="py-1">
                        <Input
                          type="text"
                          inputMode="decimal"
                          data-pos-cart={lineKey}
                          data-pos-field="qty"
                          value={item.quantity}
                          onClick={(e) => e.stopPropagation()}
                          onFocus={(e) => {
                            setActiveLineId(lineKey);
                            e.target.select();
                          }}
                          onChange={(e) =>
                            updateQuantity(lineKey, parseFloat(e.target.value) || 0)
                          }
                          onKeyDown={(e) => {
                            const next = applyQtyAdjustKey(e, item.quantity, { step });
                            if (next != null) {
                              updateQuantity(lineKey, next);
                              return;
                            }
                            onCartCellKeyDown(e, lineKey, 'qty');
                          }}
                          className="no-spinner mx-auto h-7 w-14 border text-center text-sm font-semibold tabular-nums"
                          title="Qty (pieces) — +/− keys step · type number · Enter → search"
                        />
                        {packQty && packQty > 1 ? (
                          <p className="text-[9px] text-muted-foreground text-center mt-0.5 leading-tight tabular-nums">
                            {packQty}/pack
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="py-1 text-right tabular-nums">
                        <p className="text-sm font-semibold leading-tight">
                          {Number.isFinite(item.sellingPrice)
                            ? formatBillAmount(item.sellingPrice)
                            : '—'}
                        </p>
                        {packQty && packQty > 1 && item.sellingPrice > 0 && (
                          <p className="text-[9px] text-muted-foreground text-right mt-0.5 tabular-nums leading-tight">
                            {`${formatBillAmount(item.sellingPrice)}/pc`}
                          </p>
                        )}
                      </TableCell>
                      {canApplyDiscount && (
                        <TableCell className="py-1 text-right">
                          <Input
                            type="text"
                            inputMode="decimal"
                            data-pos-cart={lineKey}
                            data-pos-field="disc"
                            value={
                              discDraftByLine[lineKey] != null
                                ? discDraftByLine[lineKey]
                                : discPercentDisplay(item)
                            }
                            onClick={(e) => e.stopPropagation()}
                            onFocus={(e) => {
                              setActiveLineId(lineKey);
                              setDiscDraftByLine((prev) => ({
                                ...prev,
                                [lineKey]: discPercentDisplay(item),
                              }));
                              e.target.select();
                            }}
                            onBlur={() => commitDiscDraft(lineKey)}
                            onChange={(e) => {
                              const raw = sanitizeDecimalTyping(e.target.value);
                              setDiscDraftByLine((prev) => ({ ...prev, [lineKey]: raw }));
                              const n = parseDecimalTyping(raw);
                              if (n != null) {
                                updateLineDiscountPercent(
                                  lineKey,
                                  Math.min(100, Math.max(0, n))
                                );
                              } else if (raw === '') {
                                updateLineDiscountPercent(lineKey, 0);
                              }
                            }}
                            onKeyDown={(e) => {
                              const dir = qtyAdjustDirection(e);
                              if (dir !== 0) {
                                e.preventDefault();
                                const base =
                                  parseDecimalTyping(
                                    discDraftByLine[lineKey] ?? discPercentDisplay(item)
                                  ) ?? 0;
                                const next =
                                  Math.round((base + dir * 0.1) * 100) / 100;
                                const clamped = Math.min(100, Math.max(0, next));
                                updateLineDiscountPercent(lineKey, clamped);
                                setDiscDraftByLine((prev) => ({
                                  ...prev,
                                  [lineKey]: clamped > 0 ? clamped.toFixed(2) : '',
                                }));
                                return;
                              }
                              if (
                                e.key === 'Enter' ||
                                e.key === 'Tab' ||
                                e.key === 'ArrowLeft' ||
                                e.key === 'ArrowRight' ||
                                e.key === 'ArrowUp' ||
                                e.key === 'ArrowDown' ||
                                e.key === 'Escape'
                              ) {
                                commitDiscDraft(lineKey);
                              }
                              onCartCellKeyDown(e, lineKey, 'disc');
                            }}
                            title="Disc% — type 9.08 · +/− steps 0.1%"
                            className="no-spinner ml-auto h-7 w-[64px] text-right text-sm tabular-nums"
                            placeholder="0.00"
                          />
                          {(Number(item.discount) || 0) > 0.001 ? (
                            <p className="text-[9px] text-muted-foreground text-right mt-0.5 tabular-nums leading-tight">
                              −{formatBillAmount(item.discount || 0)}
                            </p>
                          ) : null}
                        </TableCell>
                      )}
                      <TableCell className="py-1 text-right font-semibold tabular-nums">
                        {formatBillAmount(
                          Math.max(0, (Number(item.total) || 0) - (Number(item.discount) || 0))
                        )}
                      </TableCell>
                      <TableCell className="py-1">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeFromCart(lineKey);
                          }}
                          tabIndex={-1}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          <div className="border-t bg-muted/30 p-3 space-y-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded border bg-background px-2 py-1.5">
                <p className="text-[10px] uppercase text-muted-foreground">Payment</p>
                <Select
                  value={paymentMethod}
                  onValueChange={(v) => setPaymentMethod(v as PaymentMethod)}
                >
                  <SelectTrigger className="h-7 w-full border-0 bg-transparent p-0 text-sm font-semibold shadow-none focus:ring-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAYMENT_METHOD_OPTIONS.filter(
                      (opt) => enableCustomers || opt.id !== 'credit'
                    ).map((opt) => (
                      <SelectItem key={opt.id} value={opt.id}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="rounded border bg-background px-2 py-1.5">
                <p className="text-[10px] uppercase text-muted-foreground">Subtotal</p>
                <p className="text-sm font-semibold tabular-nums">{formatMoney(subtotal)}</p>
              </div>
              <div className="rounded border bg-background px-2 py-1.5">
                <p className="text-[10px] uppercase text-muted-foreground">Discount</p>
                <p className="text-sm font-semibold tabular-nums">{formatMoney(discountValue)}</p>
              </div>
              {taxAmount > 0 && (
                <div className="rounded border bg-background px-2 py-1.5">
                  <p className="text-[10px] uppercase text-muted-foreground">
                    {taxCaption}
                  </p>
                  <p className="text-sm font-semibold tabular-nums">{formatMoney(taxAmount)}</p>
                </div>
              )}
              {paymentMethod === 'cash' ? (
                <>
                  <div className="rounded border bg-background px-2 py-1.5">
                    <p className="text-[10px] uppercase text-muted-foreground">Received</p>
                    <Input
                      ref={receivedRef}
                      type="text"
                      inputMode="decimal"
                      value={amountReceived}
                      onChange={(e) => {
                        receivedDirtyRef.current = true;
                        setAmountReceived(sanitizeDecimalTyping(e.target.value));
                      }}
                      className="no-spinner h-7 border-0 p-0 text-sm font-semibold shadow-none focus-visible:ring-0 tabular-nums"
                      placeholder="0.00"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void requestSaveBill(false);
                        }
                      }}
                    />
                  </div>
                  <div
                    className={cn(
                      'rounded border px-2 py-1.5',
                      changeDue >= 0
                        ? 'border-emerald-500/30 bg-emerald-500/10'
                        : 'border-destructive/30 bg-destructive/10'
                    )}
                  >
                    <p className="text-[10px] uppercase text-muted-foreground">
                      {changeDue >= 0 ? 'Change' : 'Short'}
                    </p>
                    <p
                      className={cn(
                        'text-sm font-bold tabular-nums',
                        changeDue >= 0 ? 'text-emerald-700' : 'text-destructive'
                      )}
                    >
                      {formatMoney(Math.abs(changeDue))}
                    </p>
                  </div>
                </>
              ) : (
                <div className="rounded border bg-background px-2 py-1.5 sm:col-span-2">
                  <p className="text-[10px] uppercase text-muted-foreground">Amount</p>
                  <p className="text-sm font-bold tabular-nums">{formatMoney(total)}</p>
                </div>
              )}
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] uppercase text-muted-foreground">Remarks</Label>
              <Input
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Optional bill notes..."
                className="h-9 text-sm"
              />
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-baseline gap-3">
                <span className="text-sm font-semibold uppercase text-muted-foreground">Net Total</span>
                <span className="text-3xl font-black tabular-nums text-primary leading-none">
                  {formatMoney(total)}
                </span>
              </div>
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                {editingQuoteId ? (
                  <Button
                    type="button"
                    size="lg"
                    className="h-11 w-full text-base font-bold sm:w-auto sm:min-w-[200px]"
                    disabled={cart.length === 0 || checkingOut || quoting || !canEditQuotation}
                    onClick={() => void handleSaveQuotation()}
                  >
                    <FileText className="mr-2 h-4 w-4" />
                    {quoting ? 'Saving…' : 'Update Quote (F9)'}
                  </Button>
                ) : (
                  <>
                    <Button
                      type="button"
                      size="lg"
                      variant="outline"
                      className="h-11 w-full text-base font-bold sm:w-auto sm:min-w-[140px]"
                      disabled={cart.length === 0 || checkingOut || quoting}
                      onClick={() => requestSaveBill(false)}
                    >
                      <Save className="mr-2 h-4 w-4" />
                      {checkingOut
                        ? 'Saving…'
                        : editingInvoiceId
                          ? 'Update (F9)'
                          : 'Save (F9)'}
                    </Button>
                    <Button
                      type="button"
                      size="lg"
                      className="h-11 w-full text-base font-bold sm:w-auto sm:min-w-[180px]"
                      disabled={cart.length === 0 || checkingOut || quoting}
                      onClick={() => requestSaveBill(true)}
                    >
                      <Printer className="mr-2 h-4 w-4" />
                      {checkingOut
                        ? 'Saving…'
                        : editingInvoiceId
                          ? 'Print & Update (F10)'
                          : 'Print & Save (F10)'}
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Item list — virtualized + server search */}
        <div className="flex min-h-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-3 py-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              {pharmacyUx ? 'Medicine Lookup' : 'Product Lookup'}
            </span>
            <span className="text-[10px] text-muted-foreground tabular-nums">
              {lookupLoading
                ? 'Searching…'
                : `${displayProducts.length}${lookupTotal > displayProducts.length ? ` / ${lookupTotal}` : ''} items`}
            </span>
          </div>
          <div className="flex gap-1 overflow-x-auto border-b px-2 py-1.5">
            {categories.map((cat) => (
              <Button
                key={cat}
                type="button"
                size="sm"
                variant={selectedCategory === cat ? 'default' : 'outline'}
                className="h-7 shrink-0 px-2.5 text-xs"
                onClick={() => setSelectedCategory(cat)}
              >
                {cat === 'all' ? 'All' : cat}
              </Button>
            ))}
          </div>
          <VirtualProductLookup
            products={displayProducts}
            priceMode={priceMode}
            highlightProductId={highlightProductId}
            keyboardActiveIndex={lookupCursor}
            formatMoney={formatMoney}
            getUnitPrice={getUnitPrice}
            enforceExpiry={showBatchExpiry}
            managerPinConfigured={managerPinConfigured}
            shopTodayKey={todayKey()}
            pharmacyMode={pharmacyUx}
            showExpiry={showBatchExpiry}
            expiryWarnDays={taxTpl.expiryWarnDays}
            formatDate={formatDate}
            emptyLabel={
              lookupLoading
                ? 'Loading items…'
                : pharmacyUx
                  ? 'No medicine found — try generic or brand name'
                  : 'No items found — try search'
            }
            onPick={(productId) => {
              const p = displayProducts.find((x) => x.id === productId);
              addToCart(productId, 1, p);
              setSearchTerm('');
              setLookupCursor(-1);
            }}
          />
        </div>
      </div>

      <PosHotkeyBar
        pharmacyUx={pharmacyUx}
        canViewProfit={canViewProfit}
        enableQuotations={enableQuotations && canCreateQuotation}
        editingQuote={Boolean(editingQuoteId)}
        sellingQuote={Boolean(sellingQuoteId)}
      />

      {/* Temporary margin peek (Shift+V) */}
      <Dialog open={marginOpen} onOpenChange={setMarginOpen}>
        <DialogContent className="max-w-xs p-0 gap-0 overflow-hidden">
          <DialogHeader className="border-b bg-primary/10 px-4 py-2.5">
            <DialogTitle className="text-base">Invoice Margin</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 px-4 py-3 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Subtotal</span>
              <span className="font-semibold tabular-nums">{formatMoney(subtotal)}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">
                {discountLabel(discountMode, discountPercentOfSubtotal(discountValue, subtotal))}
              </span>
              <span className="font-semibold tabular-nums">{formatMoney(discountValue)}</span>
            </div>
            {taxAmount > 0 && (
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">
                  {taxCaption}
                </span>
                <span className="font-semibold tabular-nums">{formatMoney(taxAmount)}</span>
              </div>
            )}
            <div className="flex justify-between gap-4 border-t pt-2">
              <span className="text-muted-foreground">Net Total</span>
              <span className="font-bold tabular-nums">{formatMoney(total)}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Cost</span>
              <span className="font-semibold tabular-nums">{formatMoney(totalCost)}</span>
            </div>
            <div className="flex justify-between gap-4 border-t pt-2">
              <span className="font-medium">Gross Profit</span>
              <span
                className={cn(
                  'font-bold tabular-nums',
                  profit >= 0 ? 'text-emerald-600' : 'text-destructive'
                )}
              >
                {formatMoney(profit)}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Margin %</span>
              <span
                className={cn(
                  'font-semibold tabular-nums',
                  profitPct >= 0 ? 'text-emerald-600' : 'text-destructive'
                )}
              >
                {profitPct.toFixed(1)}%
              </span>
            </div>
          </div>
          <DialogFooter className="px-4 py-2.5 border-t">
            <Button size="sm" onClick={() => setMarginOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <HeldBillsDialog
        open={heldOpen}
        onOpenChange={setHeldOpen}
        bills={heldBills}
        formatMoney={formatMoney}
        onRecall={(bill) => void handleRecall(bill)}
        onDelete={(id) => void handleDeleteHeld(id)}
        onRename={handleRenameHeld}
      />

      <PosCustomerDialog
        open={customerFormOpen}
        onOpenChange={(open) => {
          if (!open) {
            closeCustomerDialog();
            window.setTimeout(() => setCreatePrefill({ name: '', phone: '' }), 220);
          } else {
            onCustomerDialogOpenChange(true);
          }
        }}
        mode={customerDialog === 'edit' ? 'edit' : 'create'}
        initial={customerDialog === 'edit' ? selectedCustomerObj : null}
        prefillName={createPrefill.name}
        prefillPhone={createPrefill.phone}
        saving={customerSaving}
        onUseOnce={customerDialog === 'create' ? applyGuestOnBill : undefined}
        onSave={handleCustomerSave}
      />

      <AlertDialog open={confirmPayOpen} onOpenChange={setConfirmPayOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm {paymentMethod} sale?</AlertDialogTitle>
            <AlertDialogDescription>
              Charge {formatMoney(total)} via{' '}
              {PAYMENT_METHOD_OPTIONS.find((o) => o.id === paymentMethod)?.label || paymentMethod}
              {customerName ? ` · ${customerName}` : ''}. This saves a new invoice.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={checkingOut}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={checkingOut}
              onClick={() => {
                setConfirmPayOpen(false);
                proceedToSave();
              }}
            >
              {checkingOut ? 'Saving…' : 'Confirm & save'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CashierConfirmDialog
        open={cashierConfirmOpen}
        onOpenChange={setCashierConfirmOpen}
        defaultUserId={user?.userCode || ''}
        onConfirmed={(session) => {
          const result = acceptSession(session);
          if (result.error) {
            toast({
              title: 'Could not switch cashier',
              description: result.error.message,
              variant: 'destructive',
            });
            return;
          }
          const u = session.user;
          confirmedSalesmanRef.current =
            String(u.fullName || u.email || '').trim() || undefined;
          void saveBill();
        }}
      />

      <BatchPickDialog
        open={batchPickOpen}
        productName={batchPick?.product.name || ''}
        product={batchPick?.product || null}
        batches={batchPick?.batches || []}
        formatDate={formatDate}
        shopTodayKey={todayKey()}
        managerPinConfigured={managerPinConfigured}
        onCancel={() => closeBatchPick()}
        onPick={(batch) => {
          if (!batchPick) return;
          const { product, qty, batches } = batchPick;
          closeBatchPick();
          const fefoHead =
            batches.find(
              (b) =>
                b.expiryDate &&
                String(b.expiryDate).trim() !== '' &&
                !isExpiredProduct(b.expiryDate, todayKey())
            ) || batches[0];
          const batchFefoBypass = !!(fefoHead && batch.id !== fefoHead.id);
          if (batchFefoBypass) {
            toast({
              title: 'Non-FEFO batch',
              description: managerPinConfigured
                ? `Batch ${batch.batchNo || '—'} is not the earliest expiry — manager PIN required at checkout.`
                : `Batch ${batch.batchNo || '—'} is not the earliest expiry — ask a manager to configure override PIN.`,
              variant: 'destructive',
            });
            if (!managerPinConfigured && !isAdmin) {
              return;
            }
          }
          const tpl = mergePrintTemplate(settings?.templateConfig);
          const expiryCheck = checkPosExpirySaleForDate(product.name, batch.expiryDate, {
            enforceExpiry: showBatchExpiry,
            expiryWarnDays: tpl.expiryWarnDays,
            today: todayKey(),
          });
          if (expiryCheck.block && managerPinConfigured) {
            askAddOverride({ product, qty, batch, batchFefoBypass });
            return;
          }
          if (expiryCheck.block) {
            toast({
              title: posExpiryBlockTitle(expiryCheck.blockReason ?? 'expired'),
              description: posExpiryBlockMessage(
                product.name,
                batch.expiryDate,
                expiryCheck.blockReason ?? 'expired'
              ),
              variant: 'destructive',
            });
            return;
          }
          if (expiryCheck.warn) {
            toast({
              title: 'Expiry / FEFO',
              description: expiryCheck.warn,
              variant: 'destructive',
            });
          }
          commitAddToCart(product, qty, { batch, batchFefoBypass });
        }}
      />

      <QuickNewProductDialog
        open={quickNewOpen}
        onOpenChange={setQuickNewOpen}
        isPharmacy={pharmacyUx}
        onCreated={(product) => {
          mergeProducts([product]);
          void addToCart(product.id, 1, product);
        }}
      />

      <ManagerOverrideDialog
        open={addOverrideOpen}
        onOpenChange={onAddOverrideOpenChange}
        onVerified={handleAddOverrideVerified}
      />

      <ManagerOverrideDialog
        open={checkoutOverrideOpen}
        onOpenChange={setCheckoutOverrideOpen}
        title="Manager override required"
        description="Some items are expired, missing expiry, or use a non-FEFO batch. Enter manager PIN to complete this sale."
        onVerified={(pin) => {
          checkoutPinRef.current = pin;
          setCheckoutOverrideOpen(false);
          void saveBill(pin);
        }}
      />
    </PageShell>
  );
}
