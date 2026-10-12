/**
 * Fetch every page of a list API until `total` is covered (or a page returns empty).
 * Keeps per-request size bounded while exports/previews can cover full history.
 */
export async function fetchAllPages<T>(opts: {
  pageSize?: number;
  fetchPage: (offset: number, limit: number) => Promise<{ items: T[]; total: number }>;
}): Promise<{ items: T[]; total: number }> {
  const pageSize = Math.min(500, Math.max(1, opts.pageSize ?? 100));
  const all: T[] = [];
  let total = Infinity;
  let offset = 0;
  let guard = 0;

  while (offset < total && guard < 10_000) {
    guard += 1;
    const { items, total: nextTotal } = await opts.fetchPage(offset, pageSize);
    total = Number.isFinite(nextTotal) ? Math.max(0, Number(nextTotal) || 0) : items.length;
    if (!items.length) break;
    all.push(...items);
    offset += items.length;
    if (items.length < pageSize) break;
  }

  return { items: all, total: Number.isFinite(total) ? total : all.length };
}
