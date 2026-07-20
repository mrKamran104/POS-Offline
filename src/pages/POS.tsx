import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePOS } from '@/contexts/POSContext';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { useShopLocale } from '@/hooks/useShopLocale';
import { printThermalReceipt } from '@/lib/print';
import { computeBillTax } from '@/lib/tax';
import { expiryWarnMessage } from '@/lib/expiry';
import { mergePrintTemplate } from '@/lib/print/types';
import { HeldBillsDialog } from '@/components/pos/HeldBillsDialog';
import { PosCustomerDialog } from '@/components/pos/PosCustomerDialog';
import { VirtualProductLookup } from '@/components/pos/VirtualProductLookup';
import { InventoryAlertMenu } from '@/components/pos/InventoryAlertMenu';
import { SyncStatusBadge } from '@/components/SyncStatusBadge';
import {
  drainLegacyLocalHeldBills,
  toInvoiceItems,
  type CartLine,
  type HeldBill,
} from '@/lib/posHeldBills';
import { saveLastInvoice, loadLastInvoice } from '@/lib/lastBill';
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
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { api } from '@/lib/api';
import { Customer, Invoice, Product, type PaymentMethod } from '@/types/pos';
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

export default function POS() {
  const {
    products,
    customers,
    addInvoice,
    addCustomer,
    updateCustomer,
    loading: posLoading,
    mergeProducts,
  } = usePOS();
  const { settings, logoUrl } = usePrintAssets();
  const { formatMoney, currency, timezone, todayKey, enableDayClose } = useShopLocale();
  const { toast } = useToast();
  const { can, canViewProfit } = usePermissions();
  const canApplyDiscount = can('discount.apply');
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
  const [searchTerm, setSearchTerm] = useState('');
  const [qtyToAdd, setQtyToAdd] = useState('1');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [priceMode, setPriceMode] = useState<PriceMode>('retail');
  const [salesman, setSalesman] = useState('');
  const [holdLabel, setHoldLabel] = useState('');
  const [activeLineId, setActiveLineId] = useState<string | null>(null);
  const [highlightProductId, setHighlightProductId] = useState<string | null>(null);
  const [remarks, setRemarks] = useState('');
  const [amountReceived, setAmountReceived] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [printReceipt, setPrintReceipt] = useState(true);
  const [checkingOut, setCheckingOut] = useState(false);
  const [heldOpen, setHeldOpen] = useState(false);
  const [heldBills, setHeldBills] = useState<HeldBill[]>([]);
  const [dayClosed, setDayClosed] = useState(false);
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

  const searchRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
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
    if (!enableDayClose) {
      setDayClosed(false);
      return;
    }
    const key = todayKey();
    api
      .getDayCloseStatus(key)
      .then((res) => setDayClosed(!!res?.closed))
      .catch(() => setDayClosed(false));
  }, [todayKey, timezone, enableDayClose]);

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
        const unitPrice = getUnitPrice(product, priceMode);
        if (Math.abs(item.sellingPrice - unitPrice) < 0.001) return item;
        return {
          ...item,
          sellingPrice: unitPrice,
          total: item.quantity * unitPrice,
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
      const fromCache = (list: Product[]) =>
        list.find((p) => (p.barcode || '').toLowerCase() === q) ||
        list.find((p) => (p.barcodeAlt || '').toLowerCase() === q) ||
        list.find((p) => p.sku.toLowerCase() === q) ||
        list.find((p) => p.name.toLowerCase() === q) ||
        list.find(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            (p.barcode || '').toLowerCase().includes(q) ||
            (p.barcodeAlt || '').toLowerCase().includes(q)
        );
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
    [lookupProducts, products, mergeProducts]
  );

  const addToCart = useCallback(
    (productId: string, qty = 1, productHint?: Product) => {
      const product =
        productHint ||
        products.find((p) => p.id === productId) ||
        lookupProducts.find((p) => p.id === productId);
      if (!product) return;

      if (product.stock < 1) {
        toast({ title: 'Out of stock', variant: 'destructive' });
        return;
      }

      const warnDays = mergePrintTemplate(settings?.templateConfig).expiryWarnDays;
      const expiryMsg = expiryWarnMessage(product.name, product.expiryDate, warnDays);
      if (expiryMsg) {
        toast({
          title: 'Expiry / FEFO',
          description: expiryMsg,
          variant: 'destructive',
        });
      }

      const addQty = Math.max(1, Math.floor(qty));
      const unitPrice = getUnitPrice(product, priceMode);

      setCart((prev) => {
        const existing = prev.find((item) => item.productId === productId);
        if (existing) {
          const nextQty = existing.quantity + addQty;
          if (nextQty > product.stock) {
            toast({
              title: 'Insufficient stock',
              description: `Available: ${product.stock}`,
              variant: 'destructive',
            });
            return prev;
          }
          // Keep custom rate if cashier locked the line
          const price = existing.rateLocked ? existing.sellingPrice : unitPrice;
          return prev.map((item) =>
            item.productId === productId
              ? { ...item, quantity: nextQty, sellingPrice: price, total: nextQty * price }
              : item
          );
        }
        if (addQty > product.stock) {
          toast({
            title: 'Insufficient stock',
            description: `Available: ${product.stock}`,
            variant: 'destructive',
          });
          return prev;
        }
        return [
          ...prev,
          {
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            quantity: addQty,
            costPrice: product.costPrice,
            sellingPrice: unitPrice,
            total: addQty * unitPrice,
            rateLocked: false,
          },
        ];
      });
      if (!products.some((p) => p.id === product.id)) {
        mergeProducts([product]);
      }
      setActiveLineId(productId);
      setHighlightProductId(productId);
      window.setTimeout(() => setHighlightProductId(null), 600);
    },
    [products, lookupProducts, priceMode, toast, mergeProducts, settings]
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
        const product = await resolveProduct(term);
        if (!product) {
          toast({ title: 'Item not found', description: term, variant: 'destructive' });
          return;
        }
        const qty = parseInt(qtyToAdd, 10) || 1;
        addToCart(product.id, qty, product);
        setSearchTerm('');
        setQtyToAdd('1');
        searchRef.current?.focus();
      } finally {
        scanBusyRef.current = false;
      }
    })();
  };

  const updateQuantity = (productId: string, nextQty: number) => {
    const product =
      products.find((p) => p.id === productId) || lookupProducts.find((p) => p.id === productId);
    if (!product) return;
    const qty = Math.max(0, Math.min(product.stock, Math.floor(nextQty)));
    if (qty <= 0) {
      setCart((prev) => prev.filter((item) => item.productId !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? { ...item, quantity: qty, total: qty * item.sellingPrice }
          : item
      )
    );
  };

  const updateLineRate = (productId: string, rate: number) => {
    if (rate < 0 || Number.isNaN(rate)) return;
    setCart((prev) =>
      prev.map((item) => {
        if (item.productId !== productId) return item;
        const product = products.find((p) => p.id === productId);
        const catalog = product ? getUnitPrice(product, priceMode) : rate;
        // Manual edit locks the rate so retail/wholesale toggle won't overwrite it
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

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
    if (activeLineId === productId) setActiveLineId(null);
  };

  const clearBill = () => {
    setCart([]);
    setSelectedCustomer('walk-in');
    setPickedCustomer(null);
    setGuestName('');
    setGuestPhone('');
    setCustomerQuery('');
    setDiscount('');
    setSearchTerm('');
    setQtyToAdd('1');
    setActiveLineId(null);
    setPriceMode('retail');
    setSalesman('');
    setHoldLabel('');
    setRemarks('');
    setAmountReceived('');
    setPaymentMethod('cash');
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
      description: 'Not saved to Customer Master',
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

  const discountValue = Math.max(0, parseFloat(discount) || 0);
  const subtotal = cart.reduce((sum, item) => sum + item.total, 0);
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

  // Keep tendered amount in sync with net total (Abuzar-style exact by default)
  useEffect(() => {
    setAmountReceived(total > 0 ? String(total) : '');
  }, [total]);

  useEffect(() => {
    if (paymentMethod !== 'cash' && total > 0) {
      setAmountReceived(String(total));
    }
  }, [paymentMethod, total]);

  const saveBill = async () => {
    if (checkingOut) return;
    if (cart.length === 0) {
      toast({ title: 'Bill is empty', variant: 'destructive' });
      return;
    }
    if (discountValue > subtotal) {
      toast({ title: 'Discount cannot exceed subtotal', variant: 'destructive' });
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
      toast({
        title: 'Day already closed',
        description: 'Sale will still save — reopen the day from Day Close if needed.',
      });
    }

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

      const salesmanName = salesman.trim() || undefined;
      const invoiceItems = toInvoiceItems(cart);
      const notes = noteParts.join(' · ');
      const tender = buildSingleTenderAmounts(paymentMethod, netTotal, receivedValue);

      const { invoiceNumber, id } = await addInvoice({
        customerId: selectedCustomer !== 'walk-in' ? selectedCustomer : undefined,
        customerName,
        items: invoiceItems,
        subtotal,
        discount: discountValue,
        tax: taxAmount,
        total: netTotal,
        profit: netProfit,
        ...tender,
        salesman: salesmanName,
        notes,
      });

      const invoiceForPrint: Invoice = {
        id,
        invoiceNumber,
        customerId: selectedCustomer !== 'walk-in' ? selectedCustomer : undefined,
        customerName,
        items: invoiceItems,
        subtotal,
        discount: discountValue,
        tax: taxAmount,
        total: netTotal,
        profit: netProfit,
        ...tender,
        salesman: salesmanName,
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
    } catch {
      toast({ title: 'Failed to save bill', variant: 'destructive' });
    } finally {
      setCheckingOut(false);
    }
  };

  const requestSaveBill = () => {
    if (checkingOut) return;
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
      rateLocked: true,
    }));
    setCart(lines);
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
    setDiscount(inv.discount > 0 ? String(inv.discount) : '');
    setSalesman(inv.salesman || '');
    setRemarks('');
    setPaymentMethod('cash');
    setAmountReceived('');
    toast({
      title: `Duplicated ${inv.invoiceNumber}`,
      description: 'Review items, then save as a new sale',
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
        priceMode,
        subtotal,
        label: label || undefined,
        salesman: salesman.trim() || undefined,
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
      await api.deleteHeldBill(bill.id);
      // Infer rateLocked for older held bills that predate the flag
      setCart(
        (bill.items || []).map((item) => {
          if (item.rateLocked) return { ...item, rateLocked: true };
          const product = products.find((p) => p.id === item.productId);
          if (!product) return { ...item, rateLocked: false };
          const retail = product.sellingPrice;
          const wholesale = getUnitPrice(product, 'wholesale');
          const matchesCatalog =
            Math.abs(item.sellingPrice - retail) < 0.001 ||
            Math.abs(item.sellingPrice - wholesale) < 0.001;
          return { ...item, rateLocked: !matchesCatalog };
        })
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
      setDiscount(bill.discount > 0 ? String(bill.discount) : '');
      setPriceMode(bill.priceMode);
      setSalesman(bill.salesman || '');
      setHoldLabel(bill.label || '');
      await refreshHeldBills();
      setHeldOpen(false);
      toast({ title: 'Bill recalled' });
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
        openNewCustomer();
        return;
      }
      if (e.key === 'F4') {
        e.preventDefault();
        qtyRef.current?.focus();
        qtyRef.current?.select();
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
        title="Sale Invoice"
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
              onClick={() => setPriceMode('wholesale')}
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
      <div className="grid shrink-0 grid-cols-1 gap-2 lg:grid-cols-[1.2fr_90px_minmax(220px,1.1fr)_110px_110px_100px]">
        <div className="space-y-1">
          <Label className="text-[11px] font-semibold uppercase text-muted-foreground">
            Item Code / Barcode / Name
          </Label>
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
              placeholder="Scan barcode or type code / name, then Enter"
              className="h-10 pl-9 font-medium"
              autoComplete="off"
            />
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] font-semibold uppercase text-muted-foreground">Qty</Label>
          <Input
            ref={qtyRef}
            type="number"
            min="1"
            value={qtyToAdd}
            onChange={(e) => setQtyToAdd(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleScanAdd();
              }
            }}
            className="h-10"
          />
        </div>
        <div className="min-w-0 space-y-1">
          <Label className="text-[11px] font-semibold uppercase text-muted-foreground">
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
                          .join(' · ') || 'Saved · Customer Master'}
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
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] font-semibold uppercase text-muted-foreground">Salesman</Label>
          <Input
            value={salesman}
            onChange={(e) => setSalesman(e.target.value)}
            placeholder="Name"
            className="h-10"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] font-semibold uppercase text-muted-foreground">Hold label</Label>
          <Input
            ref={holdLabelRef}
            value={holdLabel}
            onChange={(e) => setHoldLabel(e.target.value)}
            placeholder="Optional · F5 holds"
            className="h-10"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleHoldBill();
              }
            }}
          />
        </div>
        <div className="flex items-end">
          <Button type="button" className="h-10 w-full" onClick={handleScanAdd}>
            Add Item
          </Button>
        </div>
      </div>

      {/* Bill + items */}
      <div className="grid min-h-0 flex-1 gap-2 lg:grid-cols-[1.35fr_1fr]">
        <div className="flex min-h-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="flex items-center justify-between border-b bg-muted/50 px-3 py-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Bill Detail
            </span>
            <span className="text-xs text-muted-foreground">
              Lines <b className="text-foreground">{cart.length}</b> · Qty{' '}
              <b className="text-foreground">{totalQty}</b>
            </span>
          </div>

          <div className="app-h-scroll min-h-0 flex-1">
            <Table className="min-w-[480px]">
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 w-10 text-xs">#</TableHead>
                  <TableHead className="h-8 text-xs">Item Name</TableHead>
                  <TableHead className="h-8 w-[88px] text-center text-xs">Qty</TableHead>
                  <TableHead className="h-8 w-[100px] text-right text-xs">Rate</TableHead>
                  <TableHead className="h-8 w-[100px] text-right text-xs">Amount</TableHead>
                  <TableHead className="h-8 w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {cart.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-28 text-center text-sm text-muted-foreground">
                      Scan item to start sale
                    </TableCell>
                  </TableRow>
                ) : (
                  cart.map((item, index) => (
                    <TableRow
                      key={item.productId}
                      onClick={() => setActiveLineId(item.productId)}
                      className={cn(
                        'cursor-pointer text-sm',
                        activeLineId === item.productId && 'bg-primary/10'
                      )}
                    >
                      <TableCell className="py-1 text-xs text-muted-foreground">{index + 1}</TableCell>
                      <TableCell className="py-1">
                        <p className="font-medium leading-tight">{item.productName}</p>
                        <p className="text-[11px] text-muted-foreground font-mono">
                          {products.find((p) => p.id === item.productId)?.sku}
                        </p>
                      </TableCell>
                      <TableCell className="py-1">
                        <div className="inline-flex w-full items-center justify-center gap-0.5 rounded border p-0.5">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateQuantity(item.productId, item.quantity - 1);
                            }}
                          >
                            <Minus className="h-3 w-3" />
                          </Button>
                          <Input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              updateQuantity(item.productId, parseInt(e.target.value, 10) || 0)
                            }
                            className="h-6 w-12 border-0 p-0 text-center text-sm font-semibold shadow-none focus-visible:ring-0"
                          />
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateQuantity(item.productId, item.quantity + 1);
                            }}
                          >
                            <Plus className="h-3 w-3" />
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell className="py-1 text-right">
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.sellingPrice}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            updateLineRate(item.productId, parseFloat(e.target.value) || 0)
                          }
                          title={
                            item.rateLocked
                              ? 'Custom rate (locked) — retail/wholesale toggle will not change this'
                              : 'Edit rate to lock a custom price'
                          }
                          className={cn(
                            'ml-auto h-7 w-[88px] text-right text-sm tabular-nums',
                            item.rateLocked && 'border-amber-500/60 bg-amber-50 dark:bg-amber-950/30'
                          )}
                        />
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
                            removeFromCart(item.productId);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="border-t bg-muted/30 p-3 space-y-2">
            <div className="space-y-1">
              <Label className="text-[10px] uppercase text-muted-foreground">Payment</Label>
              <div className="flex flex-wrap gap-1">
                {PAYMENT_METHOD_OPTIONS.map((opt) => (
                  <Button
                    key={opt.id}
                    type="button"
                    size="sm"
                    variant={paymentMethod === opt.id ? 'default' : 'outline'}
                    className="h-7 px-2 text-xs"
                    onClick={() => setPaymentMethod(opt.id)}
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded border bg-background px-2 py-1.5">
                <p className="text-[10px] uppercase text-muted-foreground">Subtotal</p>
                <p className="text-sm font-semibold tabular-nums">{formatMoney(subtotal)}</p>
              </div>
              <div className="rounded border bg-background px-2 py-1.5">
                <p className="text-[10px] uppercase text-muted-foreground">Discount ({currency})</p>
                {canApplyDiscount ? (
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={discount}
                    onChange={(e) => setDiscount(e.target.value)}
                    className="h-7 border-0 p-0 text-sm font-semibold shadow-none focus-visible:ring-0"
                    placeholder="0"
                  />
                ) : (
                  <p className="text-sm font-semibold tabular-nums">{formatMoney(discountValue)}</p>
                )}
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
                      onChange={(e) => setAmountReceived(e.target.value)}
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
                <div className="rounded border bg-background px-2 py-1.5 col-span-2">
                  <p className="text-[10px] uppercase text-muted-foreground">
                    {PAYMENT_METHOD_OPTIONS.find((o) => o.id === paymentMethod)?.label || 'Paid'}
                  </p>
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
              Item Master Lookup
            </span>
            <span className="text-[10px] text-muted-foreground tabular-nums">
              {lookupLoading ? 'Searching…' : `${filteredProducts.length}${lookupTotal > filteredProducts.length ? ` / ${lookupTotal}` : ''} items`}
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
            products={filteredProducts}
            priceMode={priceMode}
            highlightProductId={highlightProductId}
            formatMoney={formatMoney}
            getUnitPrice={getUnitPrice}
            emptyLabel={lookupLoading ? 'Loading items…' : 'No items found — try search'}
            onPick={(productId) => {
              const p = filteredProducts.find((x) => x.id === productId);
              addToCart(productId, parseInt(qtyToAdd, 10) || 1, p);
              searchRef.current?.focus();
            }}
          />
        </div>
      </div>

      <HotkeyBar hint="Scan → Enter add · Received Enter = save · Esc closes customer">
        <Hotkey keys="Enter" label="Add / Save" />
        <Hotkey keys="F2" label="Search" />
        <Hotkey keys="F3" label="New Customer" />
        <Hotkey keys="F4" label="Qty" />
        <Hotkey keys="F5" label="Hold" />
        <Hotkey keys="F6" label="Recall" />
        <Hotkey keys="F7" label="Customer" />
        <Hotkey keys="F8" label="Clear" />
        <Hotkey keys="F9" label="Save Bill" />
        <Hotkey keys="F10" label="Reprint" />
        <Hotkey keys="Ctrl+D" label="Duplicate" />
        {canViewProfit && <Hotkey keys="Shift+V" label="Margin" />}
        <Hotkey keys="Del" label="Remove Line" />
      </HotkeyBar>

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
              <span className="text-muted-foreground">Discount</span>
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
    </PageShell>
  );
}
