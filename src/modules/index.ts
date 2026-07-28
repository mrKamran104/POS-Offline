export { coreModule } from './core';
export { generalModule } from './general';
export { pharmacyModule } from './pharmacy';
export { mobileModule } from './mobile';
export { cafeModule } from './cafe';
export {
  getActiveModules,
  getEditionModule,
  getEnabledFeatures,
  getEnabledReports,
  hasFeature,
  editionSupportsBatchExpiry,
} from './registry';
export type { EditionModuleDef, ModuleFeature, ModuleReportId } from './types';
