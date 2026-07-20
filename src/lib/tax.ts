/** Bill tax helpers — exclusive VAT/GST on (subtotal − discount). */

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

/** Share of invoice tax attributable to a pre-tax refund amount (item lines). */
export function proportionalReturnTax(
  invoice: { subtotal?: number; discount?: number; tax?: number | null },
  refundItemsTotal: number
): number {
  const tax = Math.max(0, Number(invoice.tax) || 0);
  if (tax <= 0) return 0;
  const taxable = Math.max(0, (Number(invoice.subtotal) || 0) - (Number(invoice.discount) || 0));
  if (taxable <= 0) return 0;
  const refund = Math.max(0, Number(refundItemsTotal) || 0);
  return Math.round(((refund / taxable) * tax) * 100) / 100;
}
