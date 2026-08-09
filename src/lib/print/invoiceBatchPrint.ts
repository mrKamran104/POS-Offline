import type { InvoiceItem } from '@/types/pos';
import { formatShopDate } from '@/lib/shopLocale';
import { formatSaleQtyLabel } from '@/lib/looseStock';
import { escapeHtml } from './utils';

function formatExpiryDateOnly(expiryDate: string | null | undefined, timezone: string): string {
  if (!expiryDate) return '—';
  return formatShopDate(String(expiryDate).slice(0, 10), timezone, 'date');
}

export type A4InvoiceTableRow = {
  itemName: string;
  batch: string;
  expiry: string;
  qty: string;
  price: number;
  /** Line / allocation net amount after discount */
  amount: number;
  /** Discount % shown on first visual row for the product line */
  discPercent?: number;
  /** Discount amount shown on first visual row */
  discAmount?: number;
};

function qtyLabel(item: InvoiceItem, rawQty: number): string {
  if (item.saleUnit && item.unitsPerPack) {
    return formatSaleQtyLabel(rawQty, item.saleUnit, item.unitsPerPack);
  }
  return String(rawQty);
}

function lineDiscountMeta(item: InvoiceItem) {
  const lineGross = Math.max(0, Number(item.total) || 0);
  const lineDisc = Math.max(0, Number(item.discount) || 0);
  const discPercent =
    Number(item.discountPercent) > 0
      ? Number(item.discountPercent)
      : lineGross > 0 && lineDisc > 0.001
        ? Math.round((lineDisc / lineGross) * 10000) / 100
        : 0;
  return { lineGross, lineDisc, discPercent };
}

/** Expand invoice lines into A4 table rows (one row per batch allocation when batch print is on). */
export function buildA4InvoiceTableRows(
  item: InvoiceItem,
  showBatch: boolean,
  timezone: string
): A4InvoiceTableRow[] {
  const { lineGross, lineDisc, discPercent } = lineDiscountMeta(item);
  const lineNet = Math.max(0, Math.round((lineGross - lineDisc) * 100) / 100);
  const allocs = item.batchAllocations;
  if (showBatch && allocs?.length) {
    const soldQty = Math.max(
      0,
      allocs.reduce((s, a) => s + (Number(a.qty) || 0), 0) || Number(item.quantity) || 0
    );
    return allocs.map((a, idx) => {
      const q = Number(a.qty) || 0;
      const share = soldQty > 0 ? q / soldQty : 0;
      const amount = Math.round(lineNet * share * 100) / 100;
      return {
        itemName: idx === 0 ? item.productName : '',
        batch: a.batchNo?.trim() || '—',
        expiry: formatExpiryDateOnly(a.expiryDate, timezone),
        qty: qtyLabel(item, q),
        price: item.sellingPrice,
        amount,
        discPercent: idx === 0 && discPercent > 0 ? discPercent : undefined,
        discAmount: idx === 0 && lineDisc > 0.001 ? lineDisc : undefined,
      };
    });
  }
  return [
    {
      itemName: item.productName,
      batch: '—',
      expiry: '—',
      qty: qtyLabel(item, item.quantity),
      price: item.sellingPrice,
      amount: lineNet,
      discPercent: discPercent > 0 ? discPercent : undefined,
      discAmount: lineDisc > 0.001 ? lineDisc : undefined,
    },
  ];
}

/** Thermal receipt: compact batch lines under each item. */
export function renderThermalItemBatchHtml(item: InvoiceItem, timezone: string): string {
  const allocs = item.batchAllocations;
  if (!allocs?.length) return '';
  return allocs
    .map((a) => {
      const batch = a.batchNo?.trim() || '—';
      const exp = formatExpiryDateOnly(a.expiryDate, timezone);
      return `<div class="item-batch">${escapeHtml(batch)} · Exp ${escapeHtml(exp)} · ×${a.qty}</div>`;
    })
    .join('');
}
