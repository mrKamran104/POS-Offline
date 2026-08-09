import { useMemo } from 'react';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { mergePrintTemplate } from '@/lib/print/types';
import { isProductLowStock, resolveReorderLevel } from '@/lib/stockAlerts';
import {
  DEFAULT_CURRENCY,
  DEFAULT_TIMEZONE,
  formatMoney as fmtMoney,
  formatAmount as fmtAmount,
  formatShopDate,
  getShopNowParts,
  getShopNowPreview,
  getShopWeekStartKey,
  isShopDateInRange,
  isShopInMonth,
  isShopThisWeek,
  isShopToday,
  isShopWithinDays,
  subShopDateKey,
  toShopDateKey,
  type ShopDateStyle,
} from '@/lib/shopLocale';

export function useShopLocale() {
  const { settings, loading, updateSettings, refetch } = useInvoiceSettings();
  const tpl = mergePrintTemplate(settings.templateConfig);

  const currency = tpl.currencySymbol || DEFAULT_CURRENCY;
  const timezone = tpl.timezone || DEFAULT_TIMEZONE;
  const shopType = tpl.shopType;
  const showBatchExpiry = tpl.showBatchExpiry;
  const expiryWarnDays = tpl.expiryWarnDays ?? 30;
  const defaultReorderLevel = tpl.lowStockThreshold;
  const enableDayClose = tpl.enableDayClose;
  const enableSuppliers = tpl.enableSuppliers;
  const enablePurchases = tpl.enablePurchases;
  const enableCustomers = tpl.enableCustomers;
  const enableQuotations = tpl.enableQuotations;
  const confirmCashierOnBill = tpl.confirmCashierOnBill;
  const taxEnabled = tpl.taxEnabled;

  return useMemo(
    () => ({
      settings,
      loading,
      updateSettings,
      refetch,
      currency,
      timezone,
      shopType,
      showBatchExpiry,
      /** Days ahead for "expiring soon" alerts and default stock report filter. */
      expiryWarnDays,
      /** Shop-wide default reorder — new products & fallback when item level is 0. */
      defaultReorderLevel,
      /** @deprecated alias */
      lowStockThreshold: defaultReorderLevel,
      enableDayClose,
      /** When false, Suppliers + supplier payments are hidden. */
      enableSuppliers,
      /** When false, Purchases + returns + purchase reports are hidden. */
      enablePurchases,
      /** When false, Customers page hidden; POS uses bill-only guest name. */
      enableCustomers,
      /** When false, Quotations page hidden. */
      enableQuotations,
      /** When true, POS asks User ID + bill PIN before each bill save. */
      confirmCashierOnBill,
      /** When false, tax collected / ex-tax labels stay hidden on reports. */
      taxEnabled,
      /** Shop default for discount field: amount (Rs) or percent (%). */
      discountMode: tpl.discountMode,
      /** Prefill on new POS bills (0 = none). */
      discountDefault: tpl.discountDefault ?? 0,
      resolveReorderLevel: (product: { reorderLevel?: number | null }) =>
        resolveReorderLevel(product, defaultReorderLevel),
      isProductLowStock: (product: { stock?: number; reorderLevel?: number | null }) =>
        isProductLowStock(product, defaultReorderLevel),
      formatMoney: (amount: number) => fmtMoney(amount, currency),
      formatAmount: (amount: number) => fmtAmount(amount),
      formatDate: (date: Date | string, style: ShopDateStyle = 'medium') =>
        formatShopDate(date, timezone, style),
      nowPreview: () => getShopNowPreview(timezone),
      isToday: (date: Date | string) => isShopToday(date, timezone),
      isThisWeek: (date: Date | string) => isShopThisWeek(date, timezone),
      isWithinDays: (date: Date | string, days: number) => isShopWithinDays(date, days, timezone),
      isInMonth: (date: Date | string, year: number, month: number) =>
        isShopInMonth(date, year, month, timezone),
      isInRange: (date: Date | string, startKey: string, endKey: string) =>
        isShopDateInRange(date, startKey, endKey, timezone),
      dateKey: (date: Date | string) => toShopDateKey(date, timezone),
      todayKey: () => toShopDateKey(new Date(), timezone),
      monthStartKey: () => {
        const { year, month } = getShopNowParts(timezone);
        return `${year}-${String(month).padStart(2, '0')}-01`;
      },
      weekStartKey: () => getShopWeekStartKey(timezone),
      subDaysFromKey: (key: string, days: number) => subShopDateKey(key, days),
      nowParts: () => getShopNowParts(timezone),
    }),
    [settings, loading, updateSettings, refetch, currency, timezone, shopType, showBatchExpiry, expiryWarnDays, defaultReorderLevel, enableDayClose, enableSuppliers, enablePurchases, enableCustomers, enableQuotations, confirmCashierOnBill, taxEnabled, tpl.discountMode, tpl.discountDefault]
  );
}
