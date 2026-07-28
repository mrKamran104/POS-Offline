import type { ShopType } from '@/lib/shopType';

/** Feature flags enabled for an edition. Expand as packs grow. */
export type ModuleFeature =
  | 'core'
  | 'batch_expiry'
  | 'loose_stock'
  | 'imei_serial'
  | 'tables'
  | 'kitchen'
  | 'delivery';

export type ModuleReportId =
  | 'sales'
  | 'stock'
  | 'purchase'
  | 'profit_loss'
  | 'day_close'
  | 'expiry_loss'
  | 'near_expiry'
  | 'imei_history'
  | 'table_turnover'
  | 'delivery';

export type EditionModuleDef = {
  id: ShopType | 'core';
  label: string;
  features: ModuleFeature[];
  /** Extra reports beyond core list (menu registration later) */
  reports: ModuleReportId[];
};
