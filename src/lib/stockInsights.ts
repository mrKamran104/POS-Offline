export type StockInsightRow = {
  productId: string;
  name: string;
  sku: string;
  stock: number;
  looseQty?: number;
  unitsPerPack?: number;
  batchNo?: string;
  expiryDate?: string | null;
  daysUntilExpiry?: number | null;
};

export type PurchaseSuggestion = {
  productId: string;
  name: string;
  sku: string;
  stock: number;
  looseQty?: number;
  unitsPerPack?: number;
  reorderLevel: number;
  suggestQty: number;
  reason: 'out' | 'low' | 'low_expiring';
  hasExpiringBatch: boolean;
  expiryDate?: string | null;
};

export type StockInsights = {
  trackExpiry: boolean;
  expiryWarnDays: number;
  lowStockThreshold: number;
  counts: {
    low: number;
    out: number;
    expired: number;
    expiring: number;
    expiringThisWeek: number;
    missingExpiry: number;
  };
  expiredRows: StockInsightRow[];
  expiringRows: StockInsightRow[];
  purchaseSuggestions: PurchaseSuggestion[];
  /** Full suggestion count before client/server limit slice. */
  purchaseSuggestionsTotal?: number;
};

export function stockAlertTotal(counts: StockInsights['counts'], trackExpiry: boolean): number {
  return (
    counts.low +
    counts.out +
    (trackExpiry ? counts.expired + counts.expiring + counts.missingExpiry : 0)
  );
}

export function purchaseSuggestionLabel(s: PurchaseSuggestion): string {
  if (s.reason === 'out') return 'Out of stock';
  if (s.reason === 'low_expiring') return 'Low + expiring soon';
  return 'Low stock';
}
