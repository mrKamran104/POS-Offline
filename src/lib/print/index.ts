export { printThermalReceipt, renderThermalReceiptHtml } from './thermalReceipt';
export type { PrintReceiptResult } from './thermalReceipt';
export { printA4Invoice, renderA4InvoiceHtml } from './a4Invoice';
export { printA4Report, renderA4ReportHtml } from './a4Report';
export {
  printSimpleA4Table,
  buildSimpleA4TableHtml,
  buildThermalLabelsHtml,
  printThermalLabels,
  type ThermalLabelItem,
  type SimpleA4TableOpts,
  type SimpleReportColumn,
  type SimpleReportSection,
  type ReportKpi,
  type PrintPageOrientation,
} from './tableReport';
export { buildA4BaseCss, a4PageSizePx, A4_SHORT_PX, A4_LONG_PX } from './styles';
export { printDayCloseReport, buildDayCloseReportHtml } from './dayCloseReport';
export {
  DEFAULT_PRINT_TEMPLATE,
  mergePrintTemplate,
  type PrintTemplateConfig,
  type SalesReportData,
  type ThermalPaperWidth,
} from './types';
export {
  buildPrintFileTitle,
  humanTitleToFileStem,
  PRINT_FILE_STEMS,
  titleFromPrintHtml,
} from './printFileTitle';

/** Customer receipt — thermal printer (default at checkout) */
export { printThermalReceipt as printCustomerReceipt } from './thermalReceipt';
