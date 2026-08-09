/** Shared helpers for computed reports (shop TZ, returns tax, line COGS/qty). */

import { resolveUnitsPerPack, saleQtyToTablets, pickSaleUnit } from './looseStock.js';

export function proportionalReturnTax(invoice, refundItemsTotal) {
  const tax = Math.max(0, Number(invoice?.tax) || 0);
  if (tax <= 0) return 0;
  // Allocate by gross line share of bill subtotal so bill-level discount does not
  // inflate the returned tax above the original invoice tax.
  const sub = Math.max(0, Number(invoice?.subtotal) || 0);
  if (sub <= 0) return 0;
  const refund = Math.max(0, Number(refundItemsTotal) || 0);
  return Math.round((refund / sub) * tax * 100) / 100;
}

/**
 * Prorate original bill discount onto a return's gross item amount
 * (same rule as purchase returns). Caps at remaining unreturned discount.
 */
export function prorateBillDiscount(billSubtotal, billDiscount, returnGross, priorDiscount = 0) {
  const sub = Math.max(0, Number(billSubtotal) || 0);
  const disc = Math.max(0, Number(billDiscount) || 0);
  const gross = Math.max(0, Number(returnGross) || 0);
  const prior = Math.max(0, Number(priorDiscount) || 0);
  if (sub <= 0.001 || disc <= 0 || gross <= 0) return 0;
  let share = Math.round(disc * (gross / sub) * 100) / 100;
  share = Math.min(share, Math.max(0, Math.round((disc - prior) * 100) / 100));
  return Math.min(share, gross);
}

/** Share of original sale-line discount for a partial return qty. */
export function proportionalLineDiscount(soldLine, returnQty) {
  const soldDisc = Math.max(0, Number(soldLine?.discount) || 0);
  const soldQty = Math.max(0, Number(soldLine?.quantity) || 0);
  const qty = Math.max(0, Number(returnQty) || 0);
  if (soldDisc <= 0 || soldQty <= 0 || qty <= 0) return 0;
  return Math.round((qty / soldQty) * soldDisc * 100) / 100;
}

/** Exclusive tax on a purchase line from rate or explicit amount. */
export function lineExclusiveTax(lineAmount, taxRatePercent, taxAmount) {
  const gross = Math.max(0, Number(lineAmount) || 0);
  if (taxAmount != null && Number.isFinite(Number(taxAmount))) {
    return Math.max(0, Math.round(Number(taxAmount) * 100) / 100);
  }
  const rate = Math.max(0, Math.min(100, Number(taxRatePercent) || 0));
  if (!(rate > 0) || !(gross > 0)) return 0;
  return Math.round(((gross * rate) / 100) * 100) / 100;
}

/** Credit GST for a return line from the original purchase line tax. */
export function proportionalLineTax(purchaseLine, returnLineTotal) {
  const pTax = Math.max(0, Number(purchaseLine?.tax) || 0);
  const pTotal = Math.max(0, Number(purchaseLine?.total) || 0);
  const refund = Math.max(0, Number(returnLineTotal) || 0);
  if (pTax <= 0 || pTotal <= 0 || refund <= 0) return 0;
  return Math.round((refund / pTotal) * pTax * 100) / 100;
}

/** Return items after discount, excluding tax (same basis as invoiceSalesExTax). */
export function saleReturnNetItems(ret) {
  const subtotal = Math.max(0, Number(ret?.subtotal) || Number(ret?.total) || 0);
  const discount = Math.max(0, Number(ret?.discount) || 0);
  return Math.max(0, Math.round((subtotal - discount) * 100) / 100);
}

/**
 * Invoice sales after bill discount, before tax.
 * Prefer total − tax when tax is stored; else subtotal − discount.
 */
export function invoiceSalesExTax(inv) {
  const subtotal = Math.max(0, Number(inv?.subtotal) || 0);
  const discount = Math.max(0, Number(inv?.discount) || 0);
  const fromSub = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
  const tax = Number(inv?.tax);
  const total = Number(inv?.total) || 0;
  if (Number.isFinite(tax) && tax >= 0 && inv?.tax != null && total > 0) {
    return Math.max(0, Math.round((total - tax) * 100) / 100);
  }
  if (subtotal > 0) return fromSub;
  return Math.max(0, Math.round(total * 100) / 100);
}

/** Tax collected on an invoice (stored tax, or derived from total − taxable). */
export function invoiceTaxAmount(inv) {
  const tax = Number(inv?.tax);
  if (Number.isFinite(tax) && tax >= 0 && inv?.tax != null) {
    return Math.round(tax * 100) / 100;
  }
  const subtotal = Math.max(0, Number(inv?.subtotal) || 0);
  const discount = Math.max(0, Number(inv?.discount) || 0);
  if (subtotal <= 0) return 0;
  const taxable = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
  const total = Number(inv?.total) || 0;
  return Math.max(0, Math.round((total - taxable) * 100) / 100);
}

/** Gross refund amount including proportional invoice tax (legacy rows had items-only total). */
export function saleReturnGross(_unused, ret, invoiceHint = null) {
  const netItems = saleReturnNetItems(ret);
  const storedTax = Number(ret.tax);
  if (Number.isFinite(storedTax) && storedTax >= 0 && ret.tax != null) {
    return Math.round((netItems + storedTax) * 100) / 100;
  }
  let inv = invoiceHint;
  if (!inv && ret && (ret.invoice_subtotal != null || ret.invoice_tax != null)) {
    inv = {
      subtotal: ret.invoice_subtotal,
      discount: ret.invoice_discount,
      tax: ret.invoice_tax,
    };
  }
  const tax = proportionalReturnTax(inv, Math.max(0, Number(ret.subtotal) || Number(ret.total) || 0));
  // Legacy: total == subtotal (items only). If total > netItems, assume tax already baked in.
  const rawTotal = Number(ret.total) || 0;
  if (rawTotal > netItems + 0.001) return rawTotal;
  return Math.round((netItems + tax) * 100) / 100;
}

/** Purchase line stock-in qty in strip (or unit) terms, including loose tabs. */
export function purchaseLineStockQty(item) {
  const received = Number(item.receivedQty ?? item.quantity) || 0;
  const loose = Math.max(0, Number(item.looseQty) || 0);
  const pack = Number(item.unitsPerPack) || 0;
  if (pack > 1 && loose > 0) return received + loose / pack;
  return received;
}

/** Sale/return movement qty in strip (or unit) terms for stock ledger. */
export function saleLineStockQty(item, product) {
  const qty = Number(item.quantity) || 0;
  if (qty <= 0) return 0;
  const pack = resolveUnitsPerPack(product) || Number(item.unitsPerPack) || 0;
  if (pack <= 1) return qty;
  const saleUnit = pickSaleUnit(item, product);
  const tablets = saleQtyToTablets(qty, saleUnit, pack);
  return tablets / pack;
}

/** Line COGS using batch allocations when present (pack-aware). */
export function invoiceLineCogs(item) {
  const qty = Number(item.quantity) || 0;
  const cost = Number(item.costPrice) || 0;
  const pack = Number(item.unitsPerPack) || 0;
  const allocs = item.batchAllocations;
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  if (Array.isArray(allocs) && allocs.length) {
    if (pack > 1) {
      return round2(
        allocs.reduce((s, a) => s + (Number(a.qty) || 0) * ((Number(a.costPrice) || 0) / pack), 0)
      );
    }
    return round2(allocs.reduce((s, a) => s + (Number(a.qty) || 0) * (Number(a.costPrice) || 0), 0));
  }
  // Legacy pack/loose: stored costPrice was strip cost while qty was tablets
  const saleUnit = item.saleUnit || 'strip';
  if (pack > 1 && saleUnit === 'loose' && cost > 0) {
    const sell = Number(item.sellingPrice) || 0;
    if (sell > 0 && cost > sell * 1.5) return round2((cost / pack) * qty);
  }
  return round2(cost * qty);
}

/** Net line revenue after line discount, or legacy bill-discount share. */
export function invoiceLineNetRevenue(item, invoice) {
  const lineRev = Number(item.total) || 0;
  const lineDisc = Number(item.discount);
  if (Number.isFinite(lineDisc) && lineDisc >= 0) {
    return Math.max(0, Math.round((lineRev - lineDisc) * 100) / 100);
  }
  const invSub = Number(invoice?.subtotal) || 0;
  const invDisc = Math.max(0, Number(invoice?.discount) || 0);
  if (invSub <= 0 || invDisc <= 0) return lineRev;
  const share = (lineRev / invSub) * invDisc;
  return Math.round((lineRev - share) * 100) / 100;
}
