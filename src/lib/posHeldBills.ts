import type { InvoiceItem, QuotationItem } from '@/types/pos';
import type { Product, ProductBatch } from '@/types/pos';

export type HeldPriceMode = 'retail' | 'wholesale';

/** Cart line may carry a locked custom rate (not persisted on final invoice). */
export type CartLine = InvoiceItem & {
  lineId?: string;
  rateLocked?: boolean;
  selectedBatchId?: string;
  selectedBatchNo?: string;
  /** Effective expiry for POS block checks (batch or FEFO head). */
  lineExpiryDate?: string | null;
  /** Picked a batch that is not the FEFO/sellable head — needs manager PIN at checkout. */
  batchFefoBypass?: boolean;
  saleUnit?: 'strip' | 'loose';
};

export type HeldBill = {
  id: string;
  heldAt: string;
  /** Optional label for parked bill rename */
  label?: string;
  customerId: string;
  customerName: string;
  items: CartLine[];
  /** Resolved currency discount (always stored). */
  discount: number;
  /** What the cashier typed (%, or amount) — preferred on recall. */
  discountInput?: number;
  discountMode?: 'amount' | 'percent';
  priceMode: HeldPriceMode;
  subtotal: number;
  salesman?: string;
};

const LEGACY_STORAGE_KEY = 'payilo_held_bills';

/** Read pre-DB localStorage holds without clearing. */
export function peekLegacyLocalHeldBills(): HeldBill[] {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Persist remaining legacy holds (or clear when empty). */
export function writeLegacyLocalHeldBills(bills: HeldBill[]) {
  try {
    if (!bills.length) {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      return;
    }
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(bills));
  } catch {
    // ignore quota / private mode
  }
}

/** Cart → quotation lines (batch/expiry snapshot; quote does not deduct stock). */
export function toQuotationItems(lines: CartLine[]): QuotationItem[] {
  return lines.map((line) => {
    const [base] = toInvoiceItems([line]);
    const { expiryOverride: _e, ...rest } = base;
    void _e;
    const expiryKey =
      line.lineExpiryDate != null && String(line.lineExpiryDate).trim()
        ? String(line.lineExpiryDate).slice(0, 10)
        : undefined;
    return {
      ...rest,
      ...(line.selectedBatchNo ? { batchNo: line.selectedBatchNo } : {}),
      ...(expiryKey ? { expiryDate: expiryKey } : {}),
      ...(line.batchFefoBypass ? { batchFefoBypass: true } : {}),
    };
  });
}

/** Quotation lines → POS cart with batch/expiry restored (falls back to product/batch). */
export function quotationItemsToCartLines(
  items: QuotationItem[],
  opts?: {
    resolveProduct?: (productId: string) => Product | undefined;
    resolveBatch?: (productId: string, batchId?: string | null) => ProductBatch | undefined;
    newLineId?: () => string;
  }
): CartLine[] {
  const newLineId =
    opts?.newLineId ||
    (() => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  return items.map((item) => {
    const batch = item.batchId ? opts?.resolveBatch?.(item.productId, item.batchId) : undefined;
    const product = opts?.resolveProduct?.(item.productId);
    const lineExpiryDate =
      item.expiryDate != null && String(item.expiryDate).trim()
        ? String(item.expiryDate).slice(0, 10)
        : batch?.expiryDate ?? product?.expiryDate ?? null;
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
      lineId: item.lineId || newLineId(),
      rateLocked: true,
      selectedBatchId: item.batchId,
      selectedBatchNo: item.batchNo || batch?.batchNo,
      lineExpiryDate,
      batchFefoBypass: item.batchFefoBypass,
      ...(item.taxRatePercent != null ? { taxRatePercent: item.taxRatePercent } : {}),
    };
  });
}

/** Strip POS-only fields before saving a final invoice. */
export function toInvoiceItems(lines: CartLine[]): InvoiceItem[] {
  return lines.map((line) => {
    const {
      productId,
      productName,
      quantity,
      costPrice,
      sellingPrice,
      total,
      discount,
      discountPercent,
      sku,
      selectedBatchId,
      batchId,
      expiryOverride,
      saleUnit,
      unitsPerPack,
      taxRatePercent,
      tax,
    } = line;
    const resolvedBatchId = selectedBatchId || batchId;
    return {
      productId,
      productName,
      quantity,
      costPrice,
      sellingPrice,
      total,
      ...(Number(discount) > 0 ? { discount: Number(discount) } : {}),
      ...(Number(discountPercent) > 0 ? { discountPercent: Number(discountPercent) } : {}),
      ...(sku ? { sku } : {}),
      ...(resolvedBatchId ? { batchId: resolvedBatchId } : {}),
      ...(expiryOverride ? { expiryOverride: true } : {}),
      ...(saleUnit ? { saleUnit } : {}),
      ...(unitsPerPack ? { unitsPerPack } : {}),
      ...(taxRatePercent != null && Number.isFinite(Number(taxRatePercent))
        ? { taxRatePercent: Number(taxRatePercent) }
        : {}),
      ...(Number(tax) > 0 ? { tax: Number(tax) } : {}),
    };
  });
}
