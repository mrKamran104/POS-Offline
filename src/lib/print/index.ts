export { printThermalReceipt, renderThermalReceiptHtml } from './thermalReceipt';
export { printA4Invoice, renderA4InvoiceHtml } from './a4Invoice';
export { printA4Report, renderA4ReportHtml } from './a4Report';
export { printSimpleA4Table, printThermalLabels } from './tableReport';
export { printDayCloseReport } from './dayCloseReport';
export {
  DEFAULT_PRINT_TEMPLATE,
  mergePrintTemplate,
  type PrintTemplateConfig,
  type SalesReportData,
  type ThermalPaperWidth,
} from './types';

/** Customer receipt — thermal printer (default at checkout) */
export { printThermalReceipt as printCustomerReceipt } from './thermalReceipt';
