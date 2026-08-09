/** Exclusive tax on a purchase/sale line from rate or explicit amount. */
export function lineExclusiveTax(
  lineAmount: number,
  taxRatePercent?: number | null,
  taxAmount?: number | null
): number {
  const gross = Math.max(0, Number(lineAmount) || 0);
  if (taxAmount != null && Number.isFinite(Number(taxAmount))) {
    return Math.max(0, Math.round(Number(taxAmount) * 100) / 100);
  }
  const rate = Math.max(0, Math.min(100, Number(taxRatePercent) || 0));
  if (!(rate > 0) || !(gross > 0)) return 0;
  return Math.round(((gross * rate) / 100) * 100) / 100;
}

/** Credit GST for a return line from the original purchase line tax. */
export function proportionalLineTax(
  purchaseLine: { total?: number; tax?: number | null } | null | undefined,
  returnLineTotal: number
): number {
  const pTax = Math.max(0, Number(purchaseLine?.tax) || 0);
  const pTotal = Math.max(0, Number(purchaseLine?.total) || 0);
  const refund = Math.max(0, Number(returnLineTotal) || 0);
  if (pTax <= 0 || pTotal <= 0 || refund <= 0) return 0;
  return Math.round((refund / pTotal) * pTax * 100) / 100;
}

export type BillTaxInput = {
  subtotal: number;
  discount: number;
  taxEnabled?: boolean;
  taxRatePercent?: number;
};

export type BillTaxResult = {
  taxable: number;
  tax: number;
  taxRatePercent: number;
  total: number;
};

export function computeBillTax(input: BillTaxInput): BillTaxResult {
  const subtotal = Math.max(0, Number(input.subtotal) || 0);
  const discount = Math.max(0, Number(input.discount) || 0);
  const taxable = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
  const enabled = Boolean(input.taxEnabled);
  const rate = enabled ? Math.max(0, Math.min(100, Number(input.taxRatePercent) || 0)) : 0;
  const tax =
    enabled && rate > 0 ? Math.round(((taxable * rate) / 100) * 100) / 100 : 0;
  const total = Math.round((taxable + tax) * 100) / 100;
  return { taxable, tax, taxRatePercent: rate, total };
}

export function isTaxInvoice(taxAmount?: number | null, taxEnabled?: boolean): boolean {
  return (Number(taxAmount) || 0) > 0.0001 || Boolean(taxEnabled);
}

/** Share of invoice tax for returned item lines (gross, before bill discount). */
export function proportionalReturnTax(
  invoice: { subtotal?: number; discount?: number; tax?: number | null },
  refundItemsTotal: number
): number {
  const tax = Math.max(0, Number(invoice.tax) || 0);
  if (tax <= 0) return 0;
  const sub = Math.max(0, Number(invoice.subtotal) || 0);
  if (sub <= 0) return 0;
  const refund = Math.max(0, Number(refundItemsTotal) || 0);
  return Math.round((refund / sub) * tax * 100) / 100;
}

/** Prorate invoice/purchase bill discount onto a return's gross item amount. */
export function prorateBillDiscount(
  billSubtotal: number,
  billDiscount: number,
  returnGross: number,
  priorDiscount = 0
): number {
  const sub = Math.max(0, Number(billSubtotal) || 0);
  const disc = Math.max(0, Number(billDiscount) || 0);
  const gross = Math.max(0, Number(returnGross) || 0);
  const prior = Math.max(0, Number(priorDiscount) || 0);
  if (sub <= 0.001 || disc <= 0 || gross <= 0) return 0;
  let share = Math.round(disc * (gross / sub) * 100) / 100;
  share = Math.min(share, Math.max(0, Math.round((disc - prior) * 100) / 100));
  return Math.min(share, gross);
}

/** Share of original line discount for a partial return qty. */
export function proportionalLineDiscount(
  soldLine: { quantity?: number; discount?: number | null } | null | undefined,
  returnQty: number
): number {
  const soldDisc = Math.max(0, Number(soldLine?.discount) || 0);
  const soldQty = Math.max(0, Number(soldLine?.quantity) || 0);
  const qty = Math.max(0, Number(returnQty) || 0);
  if (soldDisc <= 0 || soldQty <= 0 || qty <= 0) return 0;
  return Math.round((qty / soldQty) * soldDisc * 100) / 100;
}
