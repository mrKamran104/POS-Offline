import { getBuiltEdition, type ShopType } from '@/lib/shopType';
import { coreModule } from './core';
import { generalModule } from './general';
import { pharmacyModule } from './pharmacy';
import { mobileModule } from './mobile';
import { cafeModule } from './cafe';
import type { EditionModuleDef, ModuleFeature, ModuleReportId } from './types';

const EDITION_MODULES: Record<ShopType, EditionModuleDef> = {
  general: generalModule,
  pharmacy: pharmacyModule,
  mobile: mobileModule,
  cafe: cafeModule,
};

export function getEditionModule(edition: ShopType = getBuiltEdition()): EditionModuleDef {
  return EDITION_MODULES[edition] ?? generalModule;
}

export function getActiveModules(edition: ShopType = getBuiltEdition()): EditionModuleDef[] {
  return [coreModule, getEditionModule(edition)];
}

export function getEnabledFeatures(edition: ShopType = getBuiltEdition()): Set<ModuleFeature> {
  const set = new Set<ModuleFeature>();
  for (const mod of getActiveModules(edition)) {
    for (const f of mod.features) set.add(f);
  }
  return set;
}

export function hasFeature(feature: ModuleFeature, edition: ShopType = getBuiltEdition()): boolean {
  return getEnabledFeatures(edition).has(feature);
}

/** Core reports + edition-specific extras (for sidebar / hub later). */
export function getEnabledReports(edition: ShopType = getBuiltEdition()): ModuleReportId[] {
  const seen = new Set<ModuleReportId>();
  const out: ModuleReportId[] = [];
  for (const mod of getActiveModules(edition)) {
    for (const r of mod.reports) {
      if (seen.has(r)) continue;
      seen.add(r);
      out.push(r);
    }
  }
  return out;
}

/**
 * Operational batch/expiry is Settings `showBatchExpiry` (pharmacy forces on).
 * Edition features (`batch_expiry`, `loose_stock`) mark what the installer ships —
 * prefer `hasFeature` for future gates; do not infer pharmacy labels from batch alone.
 */
export function editionSupportsBatchExpiry(edition: ShopType = getBuiltEdition()): boolean {
  return hasFeature('batch_expiry', edition) || edition === 'pharmacy';
}

export type { EditionModuleDef, ModuleFeature, ModuleReportId };
