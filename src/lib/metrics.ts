import { Invoice, ProductReturn } from '@/types/pos';

export function getItemsSoldCount(invoices: Invoice[]): number {
  return invoices.reduce(
    (sum, inv) => sum + inv.items.reduce((s, item) => s + item.quantity, 0),
    0
  );
}

export function getItemsReturnedCount(returns: ProductReturn[]): number {
  return returns.reduce(
    (sum, ret) => sum + ret.items.reduce((s, item) => s + item.quantity, 0),
    0
  );
}

export function getGrossSales(invoices: Invoice[]): number {
  return invoices.reduce((sum, inv) => sum + inv.total, 0);
}

export function getGrossProfit(invoices: Invoice[]): number {
  return invoices.reduce((sum, inv) => sum + inv.profit, 0);
}

export function getReturnAmount(returns: ProductReturn[]): number {
  return returns.reduce((sum, ret) => sum + ret.total, 0);
}

export function getReturnProfitReversed(returns: ProductReturn[]): number {
  return returns.reduce((sum, ret) => sum + ret.profitReversed, 0);
}

export function getNetSales(invoices: Invoice[], returns: ProductReturn[]): number {
  return getGrossSales(invoices) - getReturnAmount(returns);
}

export function getNetProfit(invoices: Invoice[], returns: ProductReturn[]): number {
  return getGrossProfit(invoices) - getReturnProfitReversed(returns);
}

export function filterByDateRange<T extends { createdAt: string }>(
  items: T[],
  start: Date,
  end: Date
): T[] {
  return items.filter((item) => {
    const d = new Date(item.createdAt);
    return d >= start && d <= end;
  });
}
