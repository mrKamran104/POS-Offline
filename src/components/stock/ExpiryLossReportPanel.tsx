import { formatLooseStockDisplay } from '@/lib/looseStock';

export type ExpiryLossRow = {
  id: string;
  source: 'disposal' | 'supplier_return';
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
    rowCount: number;
  };
};

export const EXPIRY_LOSS_SOURCE_LABELS: Record<string, string> = {
  all: 'All events',
  disposal: 'Expired disposal',
  supplier_return: 'Supplier return',
};

export function formatExpiryLossQty(r: ExpiryLossRow): string {
  const strips = Number(r.stripQty) || 0;
  const loose = Number(r.looseQty) || 0;
  if (strips > 0 || loose > 0) {
    return formatLooseStockDisplay(strips, loose, 2, 'Pcs');
  }
  return String(r.qty ?? 0);
}
