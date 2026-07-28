import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { useAuth } from '@/contexts/AuthContext';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useDayClosedStatus } from '@/hooks/useDayClosedStatus';
import { printThermalReceipt } from '@/lib/print';
import { computeBillTax } from '@/lib/tax';
import { resolveDiscountAmount, discountAmountToInput, discountLabel, discountPercentOfSubtotal, discountDefaultFieldValue, formatDiscountFieldNumber } from '@/lib/discount';
import { checkPosExpirySaleForDate, findBlockedCartLines, isExpiredProduct, posExpiryBlockMessage, posExpiryBlockTitle } from '@/lib/expiry';
import { mergePrintTemplate } from '@/lib/print/types';
import { HeldBillsDialog } from '@/components/pos/HeldBillsDialog';
import { ImeiPickDialog } from '@/components/pos/ImeiPickDialog';
import { PosCustomerDialog } from '@/components/pos/PosCustomerDialog';
import { isMobilePos } from '@/lib/posMobile';
import type { ProductUnit } from '@/types/pos';
import { VirtualProductLookup } from '@/components/pos/VirtualProductLookup';
import { InventoryAlertMenu } from '@/components/pos/InventoryAlertMenu';
import { BatchPickDialog } from '@/components/pos/BatchPickDialog';
import { ManagerOverrideDialog } from '@/components/pos/ManagerOverrideDialog';
import { SyncStatusBadge } from '@/components/SyncStatusBadge';
import {
  drainLegacyLocalHeldBills,
  toInvoiceItems,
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
  convertSaleUnit,
  getPack,
  normalizePosQty,
  qtyStep,
  exceedsStockCap,
  maxQtyForSaleUnit,
} from '@/lib/posLooseCart';
import { cartUnitsReserved, formatSaleQtyLabel, productAfterCartReservation, stripPriceToTabletPrice } from '@/lib/looseStock';
import { formatStripQtyHint } from '@/lib/packQty';
import {
  isPharmacyPos,
  pharmacySearchPlaceholder,
  posExpiryChip,
  filterGenericOnly,
  sortPosLookupStockLast,
} from '@/lib/posPharmacy';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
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
  Minus,
  Plus,
  Trash2,
  Search,
  ShoppingCart,
  Printer,
  Eraser,
  PauseCircle,
  ListOrdered,
  AlertTriangle,
  UserPlus,
  UserPen,
  ChevronDown,
  Phone,
  Loader2,
  Copy,
  RotateCcw,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { PosHotkeyBar } from '@/components/pos/PosHotkeyBar';
import { api } from '@/lib/api';
import { Customer, Invoice, Product, type PaymentMethod, type ProductBatch } from '@/types/pos';
import { buildSingleTenderAmounts, PAYMENT_METHOD_OPTIONS } from '@/lib/paymentSplit';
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
  const {
    products,
    customers,
    addInvoice,
    addCustomer,
    updateCustomer,
    loading: posLoading,
    mergeProducts,
    clearSyncStatus,
  } = usePOS();
  const { user, isAdmin } = useAuth();
  /** Stamped on invoice from signed-in user (not shown on POS — sidebar already shows who is logged in). */
  const salesmanName = (user?.fullName || user?.email || '').trim();
  const { settings, logoUrl } = usePrintAssets();
  const { dayClosed } = useDayClosedStatus();
  const {
    formatMoney,
    currency,
    timezone,
    todayKey,
    enableDayClose,
    enableCustomers,
    showBatchExpiry,
    shopType,
    formatDate,
    discountMode,
    discountDefault,
    loading: localeLoading,
  } = useShopLocale();
  const pharmacyUx = isPharmacyPos(shopType);
  const mobileUx = isMobilePos(shopType);
  const { toast } = useToast();
  const { can, canViewProfit } = usePermissions();
  const canApplyDiscount = can('discount.apply');
  /** Line selling-price edits are treated as a discount/override privilege. */
  const canEditLineRate = canApplyDiscount || isAdmin;
  const canWholesale = can('pos.wholesale') || isAdmin;
  const canCreateCustomer = can('customers.create');
  const canEditCustomer = can('customers.edit');

  const [cart, setCart] = useState<CartLine[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState('walk-in');
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerOpen, setCustomerOpen] = useState(false);
  const [customerDialog, setCustomerDialog] = useState<'create' | 'edit' | null>(null);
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
  const [discount, setDiscount] = useState('');
  const discountPrefillApplied = useRef(false);
  const [searchTerm, setSearchTerm] = useState('');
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
  const [printReceipt, setPrintReceipt] = useState(true);
  const [checkingOut, setCheckingOut] = useState(false);
  // Synchronous lock — `checkingOut` state only updates on the next render, so two
  // F9/Enter presses in the same tick (before React re-renders) can both slip past
  // an `if (checkingOut) return;` check and post the same bill twice.
  const checkingOutRef = useRef(false);
  const [heldOpen, setHeldOpen] = useState(false);
  const [heldBills, setHeldBills] = useState<HeldBill[]>([]);
  const [nowTick, setNowTick] = useState(() => Date.now());
  /** Abuzar-style: Shift+V temporary invoice margin (not always on screen) */
  const [marginOpen, setMarginOpen] = useState(false);
  const [confirmPayOpen, setConfirmPayOpen] = useState(false);
  const [lastInvoice, setLastInvoice] = useState<Invoice | null>(() => loadLastInvoice());
  /** Skip first priceMode effect so cart is not rewritten on mount */
  const priceModeReady = useRef(false);
  const [categories, setCategories] = useState<string[]>(['all']);
  const [lookupProducts, setLookupProducts] = useState<Product[]>([]);
  const [lookupLoading, setLookupLoading] = useState(true);
  const [lookupTotal, setLookupTotal] = useState(0);
  const [batchPick, setBatchPick] = useState<{ product: Product; qty: number; batches: ProductBatch[] } | null>(
    null
  );
  const [imeiPick, setImeiPick] = useState<Product | null>(null);
  const [addOverride, setAddOverride] = useState<PendingAdd | null>(null);
  const [checkoutOverrideOpen, setCheckoutOverrideOpen] = useState(false);
  const checkoutPinRef = useRef<string | undefined>();

  const managerPinConfigured = Boolean(mergePrintTemplate(settings?.templateConfig).managerPinConfigured);

  const searchRef = useRef<HTMLInputElement>(null);
  const holdLabelRef = useRef<HTMLInputElement>(null);
  const receivedRef = useRef<HTMLInputElement>(null);
  const scanBusyRef = useRef(false);

  const refreshHeldBills = useCallback(async () => {
    try {
      const rows = (await api.getHeldBills()) as HeldBill[];
      setHeldBills(Array.isArray(rows) ? rows : []);
    } catch {
      setHeldBills([]);
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  /** Once settings load: prefill discount on empty new bill (cashier can still clear/edit). */
  useEffect(() => {
    if (localeLoading || discountPrefillApplied.current) return;
    discountPrefillApplied.current = true;
    const prefill = discountDefaultFieldValue(discountDefault, discountMode);
    if (prefill) setDiscount(prefill);
  }, [localeLoading, discountDefault, discountMode]);

  /** Load held bills from DB; migrate legacy localStorage once */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let rows = (await api.getHeldBills()) as HeldBill[];
        if (!cancelled) setHeldBills(Array.isArray(rows) ? rows : []);

        const legacy = drainLegacyLocalHeldBills();
        if (legacy.length === 0) return;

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
            // keep going — best-effort migrate
          }
        }
        rows = (await api.getHeldBills()) as HeldBill[];
        if (!cancelled) setHeldBills(Array.isArray(rows) ? rows : []);
      } catch {
        if (!cancelled) setHeldBills([]);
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
        const unitPrice = unitPriceForSale(stripCatalog, item.saleUnit || 'strip', pack);
        if (Math.abs(item.sellingPrice - unitPrice) < 0.001) return item;
        return {
          ...item,
          sellingPrice: unitPrice,
          total: Math.round(item.quantity * unitPrice * 100) / 100,
        };
      })
    );
    // only when priceMode changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceMode]);

  // Lean lookup: server search/pagination — stock patched from context cache when present
  const filteredProducts = useMemo(() => {
    return lookupProducts.map((p) => products.find((x) => x.id === p.id) || p);
  }, [lookupProducts, products]);

  const displayProducts = useMemo(() => {
    let list = filteredProducts;
    if (cart.length > 0) {
      list = list.map((p) => {
        const reserved = cartUnitsReserved(cart, p);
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
  }, [filteredProducts, cart, pharmacyUx, searchTerm, genericOnly]);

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
        if (!cancelled) {
          setLookupProducts([]);
          setLookupTotal(0);
        }
      } finally {
        if (!cancelled) setLookupLoading(false);
      }
    }, searchTerm.trim() ? 200 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [searchTerm, selectedCategory, mergeProducts]);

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
    setCustomerDialog(null);
    setCustomerQuery('');
    setPaymentMethod((m) => (m === 'credit' ? 'cash' : m));
  }, [enableCustomers]);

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
      const fromCache = (list: Product[]) => {
        if (pharmacyUx) {
          return (
            list.find((p) => (p.genericName || '').toLowerCase() === q) ||
            list.find((p) => (p.barcode || '').toLowerCase() === q) ||
            list.find((p) => (p.barcodeAlt || '').toLowerCase() === q) ||
            list.find((p) => p.sku.toLowerCase() === q) ||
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
          list.find((p) => (p.barcode || '').toLowerCase() === q) ||
          list.find((p) => (p.barcodeAlt || '').toLowerCase() === q) ||
          list.find((p) => p.sku.toLowerCase() === q) ||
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
      if (local) return local;
      try {
        const hits = (await api.getProducts({ q: term.trim(), limit: 8 })) as Product[];
        mergeProducts(hits);
        return fromCache(hits);
      } catch {
        return undefined;
      }
    },
    [lookupProducts, products, mergeProducts, pharmacyUx]
  );

  const resolveProductById = useCallback(
    (productId: string) =>
      products.find((p) => p.id === productId) || lookupProducts.find((p) => p.id === productId),
    [products, lookupProducts]
  );

  const commitAddToCart = useCallback(
    (
      product: Product,
      qty: number,
      opts?: {
        batch?: ProductBatch;
        expiryOverride?: boolean;
        batchFefoBypass?: boolean;
        unit?: ProductUnit;
      }
    ) => {
      const batch = opts?.batch;
      const unit = opts?.unit;
      const expiryOverride = opts?.expiryOverride === true;
      const batchFefoBypass = opts?.batchFefoBypass === true;
      const lineExpiryDate = batch ? batch.expiryDate : product.expiryDate;
      const pack = product.trackImei ? null : getPack(product);
      const saleUnit = product.trackImei ? 'strip' : defaultSaleUnit(product);
      const stockCap = product.trackImei
        ? Number(product.stock) || 0
        : stockCapForLine(product, batch, pack);

      if (product.trackImei && !unit) {
        toast({ title: 'Select IMEI', variant: 'destructive' });
        return;
      }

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
          ? `Available: ${tabs} tabs (${maxQtyForSaleUnit(tabs, saleUnit, pack)} ${saleUnit === 'strip' ? 'str' : 'tab'})`
          : `Available: ${tabs}`;

      setCart((prev) => {
        if (product.trackImei && unit) {
          if (prev.some((item) => item.unitId === unit.id || item.imei === unit.imei)) {
            toast({ title: 'IMEI already on bill', variant: 'destructive' });
            return prev;
          }
          const lineId = newCartLineId();
          setActiveLineId(lineId);
          return [
            ...prev,
            {
              lineId,
              productId: product.id,
              productName: product.name,
              sku: product.sku,
              quantity: 1,
              costPrice: unit.costPrice || product.costPrice || 0,
              sellingPrice: unitPrice,
              total: Math.round(unitPrice * 100) / 100,
              rateLocked: false,
              unitId: unit.id,
              imei: unit.imei,
            },
          ];
        }

        const existing = prev.find(
          (item) =>
            item.productId === product.id &&
            !item.unitId &&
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
          setActiveLineId(existing.lineId || existing.productId);
          return prev.map((item) =>
            item.lineId === existing.lineId
              ? {
                  ...item,
                  quantity: nextQty,
                  sellingPrice: price,
                  total: Math.round(nextQty * price * 100) / 100,
                }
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
        return [
          ...prev,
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
            total: Math.round(addQty * unitPrice * 100) / 100,
            rateLocked: false,
            selectedBatchId: batchId,
            selectedBatchNo: batchNo,
            lineExpiryDate,
            expiryOverride: expiryOverride || undefined,
            batchFefoBypass: batchFefoBypass || undefined,
            saleUnit,
            unitsPerPack: pack && pack > 1 ? pack : undefined,
          },
        ];
      });

      if (!products.some((p) => p.id === product.id)) {
        mergeProducts([product]);
      }
      setHighlightProductId(product.id);
      window.setTimeout(() => setHighlightProductId(null), 600);

      if (showBatchExpiry) {
        const tpl = mergePrintTemplate(settings?.templateConfig);
        const chip = posExpiryChip(lineExpiryDate, formatDate, tpl.expiryWarnDays);
        const detail: string[] = [];
        if (batch?.batchNo) detail.push(`Batch ${batch.batchNo}`);
        if (chip) detail.push(`Exp ${chip.label}`);
        const added =
          pack && pack > 1
            ? formatSaleQtyLabel(Math.max(1, qty || 1), saleUnit, pack)
            : `${Math.max(1, qty || 1)} × ${formatMoney(unitPrice)}`;
        detail.push(added);
        toast({
          title: (product.genericName || product.name).slice(0, 48),
          description: detail.join(' · '),
          duration: 2200,
        });
      }
    },
    [products, priceMode, toast, mergeProducts, showBatchExpiry, settings, formatDate, formatMoney]
  );

  const addToCart = useCallback(
    (productId: string, qty = 1, productHint?: Product) => {
      void (async () => {
        const product =
          productHint ||
          products.find((p) => p.id === productId) ||
          lookupProducts.find((p) => p.id === productId);
        if (!product) return;

        if (product.trackImei) {
          if ((Number(product.stock) || 0) < 1) {
            toast({ title: 'Out of stock', variant: 'destructive' });
            return;
          }
          setImeiPick(product);
          return;
        }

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
            if (rows.length > 1) {
              setBatchPick({ product, qty, batches: rows });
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
          setAddOverride({ product, qty, batch, expiryOverride: false });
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
    ]
  );

  const handleAddOverrideVerified = useCallback(
    (pin: string) => {
      if (!addOverride) return;
      const { product, qty, batch, batchFefoBypass } = addOverride;
      checkoutPinRef.current = pin;
      setAddOverride(null);
      commitAddToCart(product, qty, {
        batch,
        expiryOverride: true,
        batchFefoBypass,
      });
      toast({ title: 'Manager override', description: `${product.name} added with override.` });
    },
    [addOverride, commitAddToCart, toast]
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
        if (mobileUx && /[\dA-Za-z]{8,}/.test(term.replace(/\s+/g, ''))) {
          try {
            const unit = (await api.lookupProductUnit(term)) as ProductUnit;
            if (unit?.status === 'in_stock' && unit.productId) {
              let product =
                products.find((p) => p.id === unit.productId) ||
                lookupProducts.find((p) => p.id === unit.productId);
              if (!product) {
                product = (await api.getProduct(unit.productId)) as Product;
              }
              if (product) {
                commitAddToCart(product, 1, { unit });
                setSearchTerm('');
                searchRef.current?.focus();
                return;
              }
            }
          } catch {
            // not an IMEI — fall through to product search
          }
        }
        const product = await resolveProduct(term);
        if (!product) {
          toast({ title: 'Item not found', description: term, variant: 'destructive' });
          return;
        }
        const qty = 1;
        addToCart(product.id, qty, product);
        setSearchTerm('');
        searchRef.current?.focus();
      } finally {
        scanBusyRef.current = false;
      }
    })();
  };

  const updateQuantity = (lineId: string, nextQty: number) => {
    const line = cart.find((item) => (item.lineId || item.productId) === lineId);
    if (!line) return;
    if (line.imei || line.unitId) {
      toast({ title: 'IMEI lines are qty 1', variant: 'destructive' });
      return;
    }
    const product =
      products.find((p) => p.id === line.productId) ||
      lookupProducts.find((p) => p.id === line.productId);
    if (!product) return;
    const pack = getPack(product);
    const saleUnit = line.saleUnit || defaultSaleUnit(product);
    const stockCap = stockCapForLine(product, undefined, pack);
    const reservedOthers = cartUnitsReserved(
      cart.filter((item) => (item.lineId || item.productId) !== lineId),
      product
    );
    const availableTablets = Math.max(0, stockCap - reservedOthers);
    const minQ = minLineQty(saleUnit, pack);
    const rawQty =
      pack && pack > 1
        ? normalizePosQty(nextQty, availableTablets, saleUnit, pack)
        : Math.max(0, Math.min(availableTablets, Math.floor(nextQty)));
    // Floor at min qty — do not auto-remove; use trash / Delete to clear the line
    const qty = Math.max(minQ, rawQty);
    setCart((prev) =>
      prev.map((item) =>
        (item.lineId || item.productId) === lineId
          ? { ...item, quantity: qty, total: Math.round(qty * item.sellingPrice * 100) / 100 }
          : item
      )
    );
  };

  const toggleLineSaleUnit = (lineId: string) => {
    const line = cart.find((item) => (item.lineId || item.productId) === lineId);
    if (!line) return;
    const product =
      products.find((p) => p.id === line.productId) ||
      lookupProducts.find((p) => p.id === line.productId);
    const pack = getPack(product);
    if (!pack || pack <= 1) return;
    const from = line.saleUnit || 'loose';
    const target = from === 'loose' ? 'strip' : 'loose';
    const stripCatalog = getUnitPrice(product!, priceMode);
    const stockCap = stockCapForLine(product!, undefined, pack);
    const reservedOthers = cartUnitsReserved(
      cart.filter((item) => (item.lineId || item.productId) !== lineId),
      product!
    );
    const availableTablets = Math.max(0, stockCap - reservedOthers);
    const converted = convertSaleUnit(
      line,
      product!,
      stripCatalog,
      target,
      pack,
      availableTablets
    );
    setCart((prev) =>
      prev.map((item) =>
        (item.lineId || item.productId) === lineId ? { ...item, ...converted } : item
      )
    );
  };

  const updateLineRate = (lineId: string, rate: number) => {
    if (!canEditLineRate) return;
    if (rate < 0) return;
    setCart((prev) =>
      prev.map((item) => {
        if ((item.lineId || item.productId) !== lineId) return item;
        if (!Number.isFinite(rate)) {
          return {
            ...item,
            sellingPrice: NaN,
            total: 0,
            rateLocked: true,
          };
        }
        const product = products.find((p) => p.id === item.productId);
        const pack = getPack(product);
        const stripCatalog = product ? getUnitPrice(product, priceMode) : rate;
        const catalog =
          pack && pack > 1 && item.saleUnit === 'loose'
            ? stripCatalog / pack
            : stripCatalog;
        const locked = Math.abs(rate - catalog) > 0.001;
        return {
          ...item,
          sellingPrice: rate,
          total: item.quantity * rate,
          rateLocked: locked,
        };
      })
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
    const lineId = newCartLineId();
    setCart((prev) => [...prev, { ...line, lineId }]);
    setActiveLineId(lineId);
    toast({ title: 'Line duplicated' });
  };

  const posDiscountPrefill = () => discountDefaultFieldValue(discountDefault, discountMode);

  const clearBill = () => {
    setCart([]);
    setSelectedCustomer('walk-in');
    setPickedCustomer(null);
    setGuestName('');
    setGuestPhone('');
    setCustomerQuery('');
    setDiscount(posDiscountPrefill());
    setSearchTerm('');
    setActiveLineId(null);
    setPriceMode('retail');
    setHoldLabel('');
    setRemarks('');
    setAmountReceived('');
    receivedDirtyRef.current = false;
    setPaymentMethod('cash');
    setGenericOnly(false);
    setBatchPick(null);
    setAddOverride(null);
    setCheckoutOverrideOpen(false);
    setConfirmPayOpen(false);
    setCheckingOut(false);
    clearSyncStatus();
    checkoutPinRef.current = undefined;
    searchRef.current?.focus();
  };

  const openNewCustomer = () => {
    if (!canCreateCustomer) {
      toast({ title: 'Permission denied', variant: 'destructive' });
      return;
    }
    setCreatePrefill(splitCustomerPrefill(customerQuery));
    setCustomerDialog('create');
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
    setCustomerDialog('edit');
  };

  const applyGuestOnBill = (data: { name: string; phone?: string }) => {
    setSelectedCustomer('walk-in');
    setPickedCustomer(null);
    setGuestName(data.name.trim());
    setGuestPhone(data.phone?.trim() || '');
    setCustomerDialog(null);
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
      setCustomerDialog(null);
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
  const discountInput = Math.max(0, parseFloat(discount) || 0);
  const discountValue = resolveDiscountAmount(subtotal, discountInput, discountMode);
  const taxTpl = mergePrintTemplate(settings?.templateConfig);
  const billTax = computeBillTax({
    subtotal,
    discount: discountValue,
    taxEnabled: taxTpl.taxEnabled,
    taxRatePercent: taxTpl.taxRatePercent,
  });
  const taxAmount = billTax.tax;
  const total = billTax.total;
  const totalCost = cart.reduce((sum, item) => sum + item.costPrice * item.quantity, 0);
  const profit = billTax.taxable - totalCost;
  const profitPct = billTax.taxable > 0 ? (profit / billTax.taxable) * 100 : 0;
  const totalQty = cart.reduce((sum, item) => sum + item.quantity, 0);
  const taxLabel = taxTpl.taxLabel || 'VAT';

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

  // Keep tendered amount in sync with net total (Abuzar-style exact by default) —
  // but only until the cashier has actually typed their own Received amount, so
  // adding one more item after they've entered real cash tendered doesn't silently
  // wipe it back down (and zero out the Change Due they already showed the customer).
  useEffect(() => {
    if (receivedDirtyRef.current) return;
    setAmountReceived(total > 0 ? String(total) : '');
  }, [total]);

  useEffect(() => {
    if (paymentMethod !== 'cash' && total > 0) {
      receivedDirtyRef.current = false;
      setAmountReceived(String(total));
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
    if (discountMode === 'percent' && discountInput > 100) {
      toast({ title: 'Discount cannot exceed 100%', variant: 'destructive' });
      return;
    }
    if (discountValue > subtotal) {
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
      const noteParts = [
        priceMode === 'wholesale' ? 'Wholesale' : 'Retail',
        `Paid: ${receivedValue}`,
        change > 0 ? `Change: ${change}` : null,
        remarks.trim() || null,
      ].filter(Boolean);

      const invoiceSalesman = salesmanName || undefined;
      const invoiceItems = toInvoiceItems(cart);
      const notes = noteParts.join(' · ');
      const tender = buildSingleTenderAmounts(paymentMethod, netTotal, receivedValue);

      const { invoiceNumber, id, items: savedItems } = await addInvoice({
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
        createdAt: new Date().toISOString(),
        notes,
      };

      saveLastInvoice(invoiceForPrint);
      setLastInvoice(invoiceForPrint);
      clearBill();

      if (printReceipt) {
        const printed = await printThermalReceipt(invoiceForPrint, settings, logoUrl);
        if (!printed) {
          toast({
            title: 'Print blocked',
            description: 'Bill saved. Allow pop-ups to print receipts.',
            variant: 'destructive',
          });
        }
      }

      toast({
        title: `Saved ${invoiceNumber}`,
        description:
          change > 0
            ? `Change: ${formatMoney(change)} · Ready for next bill`
            : 'Ready for next bill',
      });
      searchRef.current?.focus();
    } catch (error) {
      toast({
        title: 'Failed to save bill',
        description: error instanceof Error ? error.message : undefined,
        variant: 'destructive',
      });
    } finally {
      checkingOutRef.current = false;
      setCheckingOut(false);
    }
  };

  const requestSaveBill = () => {
    if (checkingOutRef.current) return;
    if (cart.length === 0) {
      toast({ title: 'Bill is empty', variant: 'destructive' });
      return;
    }
    if (paymentMethod !== 'cash') {
      setConfirmPayOpen(true);
      return;
    }
    void saveBill();
  };

  const handleReprintLast = async () => {
    const inv = lastInvoice || loadLastInvoice();
    if (!inv) {
      toast({ title: 'No last bill to reprint', variant: 'destructive' });
      return;
    }
    setLastInvoice(inv);
    const ok = await printThermalReceipt(inv, settings, logoUrl);
    if (!ok) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups for this app, then try again.',
        variant: 'destructive',
      });
      return;
    }
    toast({ title: `Reprinted ${inv.invoiceNumber}` });
  };

  const handleDuplicateLast = () => {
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
    const lines: CartLine[] = inv.items.map((item) => ({
      ...item,
      lineId: newCartLineId(),
      rateLocked: true,
    }));
    const blockedLines = findBlockedCartLines(lines, resolveProductById, showBatchExpiry, todayKey());
    const blockedIds = new Set(blockedLines.map((l) => l.productId));
    const safeLines = blockedIds.size ? lines.filter((l) => !blockedIds.has(l.productId)) : lines;
    if (safeLines.length === 0) {
      toast({
        title: 'Cannot duplicate bill',
        description: 'Every line is expired or missing expiry date.',
        variant: 'destructive',
      });
      return;
    }
    setCart(safeLines);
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
    {
      const recallSub = safeLines.reduce((s, l) => s + (Number(l.total) || 0), 0);
      setDiscount(discountAmountToInput(inv.discount || 0, recallSub, discountMode));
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

  const handleHoldBill = async () => {
    if (cart.length === 0) {
      toast({ title: 'Nothing to hold', variant: 'destructive' });
      return;
    }
    // Prefer typed hold label; else customer name — never block with window.prompt
    const label = holdLabel.trim() || (customerName !== 'Walk-in Customer' ? customerName : '');
    try {
      await api.createHeldBill({
        customerId: selectedCustomer,
        customerName,
        items: cart,
        discount: discountValue,
        discountInput: canApplyDiscount ? discountInput : 0,
        discountMode,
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
      // Infer rateLocked for older held bills that predate the flag
      const recalled: CartLine[] = (bill.items || []).map((item) => {
          const base =
            item.rateLocked
              ? { ...item, rateLocked: true as const }
              : (() => {
                  const product = products.find((p) => p.id === item.productId);
                  if (!product) return { ...item, rateLocked: false as const };
                  // Same catalog math as updateLineRate / cart (pack + loose conversion)
                  const pack = getPack(product);
                  const stripCatalog = getUnitPrice(product, bill.priceMode);
                  const catalog = unitPriceForSale(
                    stripCatalog,
                    item.saleUnit || 'strip',
                    pack
                  );
                  const matchesCatalog = Math.abs(item.sellingPrice - catalog) < 0.001;
                  return { ...item, rateLocked: !matchesCatalog };
                })();
          return { ...base, lineId: base.lineId || newCartLineId() };
        });
      const blockedLines = findBlockedCartLines(recalled, resolveProductById, showBatchExpiry, todayKey());
      const blockedIds = new Set(blockedLines.map((l) => l.productId));
      const safeLines = blockedIds.size ? recalled.filter((l) => !blockedIds.has(l.productId)) : recalled;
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
      setCart(safeLines);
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
      {
        const recallSub = safeLines.reduce((s, l) => s + (Number(l.total) || 0), 0);
        const savedInput = bill.discountInput;
        const savedMode = bill.discountMode;
        if (
          savedInput != null &&
          savedInput > 0 &&
          (!savedMode || savedMode === discountMode)
        ) {
          setDiscount(formatDiscountFieldNumber(savedInput));
        } else {
          setDiscount(discountAmountToInput(bill.discount || 0, recallSub, discountMode));
        }
      }
      setPriceMode(bill.priceMode);
      setHoldLabel(bill.label || '');
      await refreshHeldBills();
      setHeldOpen(false);
      toast({
        title: 'Bill recalled',
        description:
          blockedLines.length > 0
            ? `${blockedLines.length} blocked line(s) removed (expired or no expiry)`
            : undefined,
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
      // Abuzar: Shift+V = invoice margin / P&L peek (works even while typing)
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

      if (heldOpen || customerDialog || marginOpen || customerOpen) {
        return;
      }

      const tag = (e.target as HTMLElement)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      // F2 always returns to item search (cashier home key)
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        if (enableCustomers) openNewCustomer();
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
        requestSaveBill();
        return;
      }
      if (e.key === 'F10') {
        e.preventDefault();
        void handleReprintLast();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D')) {
        e.preventDefault();
        handleDuplicateLast();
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
    activeLineId,
    cart,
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
    printReceipt,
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
          pharmacyUx ? 'Pharmacy Sale' : mobileUx ? 'Mobile Sale' : 'Sale Invoice'
        }
        icon={ShoppingCart}
        subtitle={shopTime}
        notice={
          dayClosed ? (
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
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 px-2 sm:px-3"
            disabled={!lastInvoice}
            title={lastInvoice ? `Reprint ${lastInvoice.invoiceNumber}` : 'No last bill'}
            onClick={() => void handleReprintLast()}
          >
            <RotateCcw className="h-3.5 w-3.5 sm:mr-1" />
            <span className="hidden sm:inline">Reprint</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 px-2 sm:px-3"
            disabled={!lastInvoice}
            title="Copy last bill lines into a new sale"
            onClick={handleDuplicateLast}
          >
            <Copy className="h-3.5 w-3.5 sm:mr-1" />
            <span className="hidden sm:inline">Duplicate</span>
          </Button>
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
                : mobileUx
                  ? 'Model / IMEI / Barcode'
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
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleScanAdd();
                }
              }}
              placeholder={
                mobileUx
                  ? 'Model / IMEI / barcode — scan or type, Enter'
                  : pharmacySearchPlaceholder(pharmacyUx)
              }
              className="h-10 pl-9 font-medium"
              autoComplete="off"
            />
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
      <div className="grid min-h-0 flex-1 gap-2 lg:grid-cols-[1.35fr_1fr]">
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
            <Table className={cn('min-w-[480px]', showBatchExpiry && 'min-w-[560px]')}>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 w-10 text-xs">#</TableHead>
                  <TableHead className="h-8 text-xs">{pharmacyUx ? 'Medicine' : 'Item Name'}</TableHead>
                  {showBatchExpiry && (
                    <TableHead className="h-8 w-[72px] text-xs">Exp</TableHead>
                  )}
                  <TableHead className="h-8 w-[88px] text-center text-xs">Qty</TableHead>
                  <TableHead className="h-8 w-[100px] text-right text-xs">
                    {pharmacyUx ? 'MRP' : 'Rate'}
                  </TableHead>
                  <TableHead className="h-8 w-[100px] text-right text-xs">Amount</TableHead>
                  <TableHead className="h-8 w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {cart.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={showBatchExpiry ? 7 : 6}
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
                    const saleUnit = item.saleUnit || (packQty ? 'loose' : 'strip');
                    const step = packQty ? qtyStep(saleUnit, packQty) : 1;
                    const expiryChip = showBatchExpiry
                      ? posExpiryChip(item.lineExpiryDate, formatDate, taxTpl.expiryWarnDays)
                      : null;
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
                            {(lineProduct?.sku || item.selectedBatchNo || item.imei) && (
                              <p className="text-[10px] text-muted-foreground font-mono truncate leading-tight">
                                {[lineProduct?.sku, item.selectedBatchNo, item.imei ? `IMEI ${item.imei}` : '']
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            )}
                            {!item.imei &&
                              lineProduct?.compatibleModels &&
                              lineProduct.compatibleModels.length > 0 && (
                                <p className="text-[10px] text-primary/80 truncate leading-tight">
                                  Fits: {lineProduct.compatibleModels.slice(0, 4).join(', ')}
                                  {lineProduct.compatibleModels.length > 4 ? '…' : ''}
                                </p>
                              )}
                          </div>
                          {packQty ? (
                            <Badge
                              variant={saleUnit === 'loose' ? 'default' : 'secondary'}
                              className="shrink-0 text-[9px] h-4 px-1 cursor-pointer"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLineSaleUnit(lineKey);
                              }}
                            >
                              {saleUnit === 'loose' ? 'Tab' : 'Str'}
                            </Badge>
                          ) : null}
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
                      {showBatchExpiry && (
                        <TableCell className="py-1 text-[10px] tabular-nums">
                          <span className={cn('block leading-tight', expiryChip?.className)}>
                            {expiryChip?.label ?? '—'}
                          </span>
                        </TableCell>
                      )}
                      <TableCell className="py-1">
                        <div className="inline-flex w-full items-center justify-center gap-0.5 rounded border p-0.5">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6"
                            disabled={!!(item.imei || item.unitId)}
                            onClick={(e) => {
                              e.stopPropagation();
                              updateQuantity(lineKey, item.quantity - step);
                            }}
                          >
                            <Minus className="h-3 w-3" />
                          </Button>
                          <Input
                            type="number"
                            min={packQty ? (saleUnit === 'loose' ? 1 : 1) : 1}
                            step={step}
                            value={item.quantity}
                            disabled={!!(item.imei || item.unitId)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              updateQuantity(lineKey, parseFloat(e.target.value) || 0)
                            }
                            className="h-6 w-12 border-0 p-0 text-center text-sm font-semibold shadow-none focus-visible:ring-0"
                          />
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6"
                            disabled={!!(item.imei || item.unitId)}
                            onClick={(e) => {
                              e.stopPropagation();
                              updateQuantity(lineKey, item.quantity + step);
                            }}
                          >
                            <Plus className="h-3 w-3" />
                          </Button>
                        </div>
                        {packQty && saleUnit === 'loose' ? (
                          <p className="text-[9px] text-muted-foreground text-center mt-0.5 leading-tight tabular-nums">
                            {formatStripQtyHint(item.quantity, packQty, 'loose')}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="py-1 text-right">
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={Number.isFinite(item.sellingPrice) ? item.sellingPrice : ''}
                          disabled={!canEditLineRate}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            updateLineRate(
                              lineKey,
                              raw === '' ? NaN : parseFloat(raw)
                            );
                          }}
                          title={
                            !canEditLineRate
                              ? 'Rate editing requires discount permission (or admin)'
                              : item.rateLocked
                                ? 'Custom rate (locked) — retail/wholesale toggle will not change this'
                                : 'Edit rate to lock a custom price'
                          }
                          className={cn(
                            'ml-auto h-7 w-[88px] text-right text-sm tabular-nums',
                            !canEditLineRate && 'cursor-not-allowed opacity-70',
                            item.rateLocked && canEditLineRate && 'border-amber-500/60 bg-amber-50 dark:bg-amber-950/30'
                          )}
                        />
                        {packQty && packQty > 1 && item.sellingPrice > 0 && (
                          <p className="text-[9px] text-muted-foreground text-right mt-0.5 tabular-nums leading-tight">
                            {saleUnit === 'loose'
                              ? `${formatMoney(item.sellingPrice)}/tab`
                              : `${formatMoney(stripPriceToTabletPrice(item.sellingPrice, packQty))}/tab`}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="py-1 text-right font-semibold tabular-nums">
                        {formatMoney(item.total)}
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
              <div className="relative">
                <div className="rounded border bg-background px-2 py-1.5">
                  <p className="text-[10px] uppercase text-muted-foreground">
                    Discount ({discountMode === 'percent' ? '%' : currency})
                  </p>
                  {canApplyDiscount ? (
                    <Input
                      type="number"
                      min="0"
                      max={discountMode === 'percent' ? 100 : undefined}
                      step="0.01"
                      value={discount}
                      onChange={(e) => setDiscount(e.target.value)}
                      className="h-7 border-0 p-0 text-sm font-semibold shadow-none focus-visible:ring-0 tabular-nums"
                      placeholder="0"
                    />
                  ) : (
                    <p className="text-sm font-semibold tabular-nums">{formatMoney(discountValue)}</p>
                  )}
                </div>
                {canApplyDiscount && discountMode === 'percent' && discountValue > 0 ? (
                  <p className="pointer-events-none absolute left-0 top-full z-10 mt-0.5 whitespace-nowrap px-0.5 text-[10px] leading-none text-muted-foreground tabular-nums">
                    = {formatMoney(discountValue)}
                  </p>
                ) : null}
              </div>
              {taxAmount > 0 && (
                <div className="rounded border bg-background px-2 py-1.5">
                  <p className="text-[10px] uppercase text-muted-foreground">
                    {taxLabel} ({taxTpl.taxRatePercent}%)
                  </p>
                  <p className="text-sm font-semibold tabular-nums">{formatMoney(taxAmount)}</p>
                </div>
              )}
              {paymentMethod === 'cash' ? (
                <>
                  <div className="rounded border bg-background px-2 py-1.5">
                    <p className="text-[10px] uppercase text-muted-foreground">Received ({currency})</p>
                    <Input
                      ref={receivedRef}
                      type="number"
                      min="0"
                      step="0.01"
                      value={amountReceived}
                      onChange={(e) => {
                        receivedDirtyRef.current = true;
                        setAmountReceived(e.target.value);
                      }}
                      className="h-7 border-0 p-0 text-sm font-semibold shadow-none focus-visible:ring-0 tabular-nums"
                      placeholder="0"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void requestSaveBill();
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
              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline gap-3">
                  <span className="text-sm font-semibold uppercase text-muted-foreground">Net Total</span>
                  <span className="text-3xl font-black tabular-nums text-primary leading-none">
                    {formatMoney(total)}
                  </span>
                </div>
                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
                  <Checkbox
                    checked={printReceipt}
                    onCheckedChange={(v) => setPrintReceipt(v === true)}
                  />
                  Print receipt after save
                </label>
              </div>
              <Button
                type="button"
                size="lg"
                className="h-11 w-full text-base font-bold sm:w-auto sm:min-w-[200px]"
                disabled={cart.length === 0 || checkingOut}
                onClick={() => requestSaveBill()}
              >
                <Printer className="mr-2 h-4 w-4" />
                {checkingOut ? 'Saving…' : 'Save Bill (F9)'}
              </Button>
            </div>
          </div>
        </div>

        {/* Item list — virtualized + server search */}
        <div className="flex min-h-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-3 py-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              {pharmacyUx
                ? 'Medicine Lookup'
                : mobileUx
                  ? 'Phone / Accessory Lookup'
                  : 'Product Lookup'}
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
              searchRef.current?.focus();
            }}
          />
        </div>
      </div>

      <PosHotkeyBar pharmacyUx={pharmacyUx} canViewProfit={canViewProfit} />

      {/* Abuzar-style temporary margin peek (Shift+V) */}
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
                {discountLabel(
                  discountMode,
                  discountMode === 'percent'
                    ? discountInput
                    : discountPercentOfSubtotal(discountValue, subtotal)
                )}
              </span>
              <span className="font-semibold tabular-nums">{formatMoney(discountValue)}</span>
            </div>
            {taxAmount > 0 && (
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">
                  {taxLabel} ({taxTpl.taxRatePercent}%)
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

      <ImeiPickDialog
        open={!!imeiPick}
        product={imeiPick}
        onOpenChange={(open) => {
          if (!open) setImeiPick(null);
        }}
        onPick={(unit) => {
          if (!imeiPick) return;
          const product = imeiPick;
          setImeiPick(null);
          commitAddToCart(product, 1, { unit });
        }}
      />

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
        open={!!customerDialog}
        onOpenChange={(open) => {
          if (!open) {
            setCustomerDialog(null);
            setCreatePrefill({ name: '', phone: '' });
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
                void saveBill();
              }}
            >
              {checkingOut ? 'Saving…' : 'Confirm & save'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <BatchPickDialog
        open={!!batchPick}
        productName={batchPick?.product.name || ''}
        product={batchPick?.product || null}
        batches={batchPick?.batches || []}
        formatDate={formatDate}
        shopTodayKey={todayKey()}
        managerPinConfigured={managerPinConfigured}
        onCancel={() => setBatchPick(null)}
        onPick={(batch) => {
          if (!batchPick) return;
          const { product, qty, batches } = batchPick;
          setBatchPick(null);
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
            setAddOverride({ product, qty, batch, batchFefoBypass });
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

      <ManagerOverrideDialog
        open={!!addOverride}
        onOpenChange={(open) => {
          if (!open) setAddOverride(null);
        }}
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
