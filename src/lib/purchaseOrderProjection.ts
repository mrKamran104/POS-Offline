export type PoProjectionRow = {
  productId: string;
  productName: string;
  sku: string;
  stock: number;
  soldInPeriod: number;
  avgDaily: number;
  onOrder: number;
  coverDays: number;
  suggestQty: number;
  tradePrice?: number;
  unitsPerPack?: number;
  supplierId: string;
  supplierName: string;
};

export type PoProjectionGroup = {
  supplierId: string | null;
  supplierName: string;
  items: PoProjectionRow[];
  subtotal?: number;
  itemCount: number;
};

export type PoProjectionReport = {
  from: string;
  to: string;
  lookbackDays: number;
  coverDays: number;
  onlyWithSales: boolean;
  rows: PoProjectionRow[];
  rowCount: number;
  groups: PoProjectionGroup[];
  groupCount: number;
};
