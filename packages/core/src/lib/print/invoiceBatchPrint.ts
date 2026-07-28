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
  amount: number;
};

function qtyLabel(item: InvoiceItem, rawQty: number): string {
  if (item.saleUnit && item.unitsPerPack) {
    return formatSaleQtyLabel(rawQty, item.saleUnit, item.unitsPerPack);
  }
  return String(rawQty);
}

/** Expand invoice lines into A4 table rows (one row per batch allocation when batch print is on). */
export function buildA4InvoiceTableRows(
  item: InvoiceItem,
  showBatch: boolean,
  timezone: string
): A4InvoiceTableRow[] {
  const allocs = item.batchAllocations;
  if (showBatch && allocs?.length) {
    return allocs.map((a, idx) => ({
      itemName: idx === 0 ? item.productName : '',
      batch: a.batchNo?.trim() || '—',
      expiry: formatExpiryDateOnly(a.expiryDate, timezone),
      qty: qtyLabel(item, a.qty),
      price: item.sellingPrice,
      amount: Math.round(a.qty * item.sellingPrice * 100) / 100,
    }));
  }
  const imei = item.imei?.trim();
  return [
    {
      itemName: item.productName,
      batch: imei ? `IMEI ${imei}` : '—',
      expiry: '—',
      qty: qtyLabel(item, item.quantity),
      price: item.sellingPrice,
      amount: item.total,
    },
  ];
}

/** Thermal receipt: compact batch / IMEI lines under each item. */
export function renderThermalItemBatchHtml(item: InvoiceItem, timezone: string): string {
  const imei = item.imei?.trim();
  if (imei) {
    return `<div class="item-batch">IMEI ${escapeHtml(imei)}</div>`;
  }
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
