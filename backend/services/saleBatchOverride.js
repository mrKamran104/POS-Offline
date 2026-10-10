/**
 * Shared Non-FEFO / manager-PIN helpers for sale create, edit, and quote convert.
 */

/**
 * When a line picks a batch that is not the sellable/FEFO head, require manager PIN (or admin).
 * Mutates overrideAuthorized via callbacks on `ctx`.
 *
 * @returns {{ ok: true } | { ok: false, status: number, error: string, needsPin?: boolean }}
 */
export async function assertNonFefoBatchPins({
  items,
  batchMode,
  isAdminUser,
  stockService,
  productsRepository,
  authorizeManagerOverride,
}) {
  if (!batchMode || !Array.isArray(items)) return { ok: true };

  for (const item of items) {
    const pid = item?.productId;
    const pickedId = item?.batchId ? String(item.batchId) : '';
    if (!pid || !pickedId) continue;
    const head =
      (await stockService.getSellableHeadBatch(pid)) || (await stockService.getFefoHeadBatch(pid));
    if (!head?.id || head.id === pickedId) continue;
    if (isAdminUser) continue;
    const auth = await authorizeManagerOverride();
    if (!auth.ok && !auth.needsPin) {
      return { ok: false, status: auth.status || 403, error: auth.error };
    }
    if (!auth.ok || auth.needsPin) {
      const product = await productsRepository.getById(pid);
      const name = product?.name || item.productName || 'item';
      return {
        ok: false,
        status: 400,
        needsPin: true,
        error: `Non-FEFO batch for ${name}: manager PIN required to sell a later batch`,
        code: 'MANAGER_PIN_REQUIRED',
      };
    }
  }
  return { ok: true };
}

/** Normalize manager-override / PIN failure into an HTTP response body. */
export function pinRequiredResponse(error, { needsPin = true, code = 'MANAGER_PIN_REQUIRED' } = {}) {
  return {
    error: error || 'Manager PIN required',
    ...(needsPin ? { needsPin: true, code } : {}),
  };
}
