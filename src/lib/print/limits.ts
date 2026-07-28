export {
  PRINT_FIELD_LIMITS,
  SETTINGS_FIELD_LIMITS,
  clampText,
  clampText as clampPrintField,
  getTextCountProps,
  getTextCountProps as getFieldCountProps,
  getSettingsTextCountProps,
  getTaxRateCounterProps,
  getLowStockCounterProps,
  getExpiryDaysCounterProps,
  getNumericCountProps,
  clampTemplateConfig,
  clampCompanyFields,
  clampSettingsText,
} from '@/lib/fieldLimits';

export type { PrintFieldKey, SettingsTextFieldKey } from '@/lib/fieldLimits';
