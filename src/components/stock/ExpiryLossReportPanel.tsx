import { formatLooseStockDisplay } from '@/lib/looseStock';

export type ExpiryLossSource = 'disposal' | 'supplier_return' | 'on_shelf';

export type ExpiryLossRow = {
  id: string;
  source: ExpiryLossSource;
  date: string;
  ref: string;
  productId: string;
  productName: string;
  batchNo?: string;
  expiryDate?: string | null;
  qty: number;
  stripQty?: number;
  looseQty?: number;
  unitCost: number;
  value: number;
  location?: string;
  supplierName?: string;
  purchaseNumber?: string;
  notes?: string;
};

export type ExpiryLossData = {
  from: string | null;
  to: string | null;
  rows: ExpiryLossRow[];
  totals: {
    disposalQty: number;
    disposalLoss: number;
    returnQty: number;
    returnValue: number;
    onShelfQty?: number;
    onShelfValue?: number;
    rowCount: number;
  };
};

export const EXPIRY_LOSS_SOURCE_LABELS: Record<string, string> = {
  all: 'All events',
  on_shelf: 'Expired on shelf',
  disposal: 'Expired disposal',
  supplier_return: 'Supplier return',
};

export function expiryLossTypeLabel(source: string): string {
  if (source === 'disposal') return 'Disposal';
  if (source === 'supplier_return') return 'Return';
  if (source === 'on_shelf') return 'On shelf';
  return source;
}

export function formatExpiryLossQty(r: ExpiryLossRow): string {
  const strips = Number(r.stripQty) || 0;
  const loose = Number(r.looseQty) || 0;
  if (strips > 0 || loose > 0) {
    return formatLooseStockDisplay(strips, loose, 2, 'Pcs');
  }
  return String(r.qty ?? 0);
}
