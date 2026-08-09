/**
 * Purchase order line helpers (ordered vs cumulative received).
 */

export function parsePoItems(raw) {
  try {
    const items = JSON.parse(raw || '[]');
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

/** Derive fulfillment status from ordered vs received strip qtys. */
export function purchaseOrderStatusFromItems(items, currentStatus) {
  if (currentStatus === 'cancelled') return 'cancelled';
  let ordered = 0;
  let received = 0;
  for (const it of items || []) {
    ordered += Math.max(0, Number(it.quantity) || 0);
    received += Math.max(0, Number(it.receivedQty) || 0);
  }
  if (ordered <= 0) return 'open';
  if (received <= 0) return 'open';
  if (received + 0.001 >= ordered) return 'closed';
  return 'partial';
}

export function remainingPoQty(line) {
  const ordered = Math.max(0, Number(line?.quantity) || 0);
  const received = Math.max(0, Number(line?.receivedQty) || 0);
  return Math.max(0, ordered - received);
}

/**
 * Apply a stock-in against PO lines (match by productId).
 * Returns updated items array; throws if over-receive.
 */
export function applyReceiveToPoItems(poItems, receiveItems) {
  const next = (poItems || []).map((line) => ({ ...line }));
  const byProduct = new Map();
  for (let i = 0; i < next.length; i++) {
    const pid = next[i]?.productId;
    if (!pid) continue;
    if (!byProduct.has(pid)) byProduct.set(pid, []);
    byProduct.get(pid).push(i);
  }

  for (const recv of receiveItems || []) {
    const pid = recv?.productId;
    if (!pid) continue;
    const qty = Math.max(0, Number(recv.receivedQty != null ? recv.receivedQty : recv.quantity) || 0);
    if (!(qty > 0)) continue;
    const idxs = byProduct.get(pid);
    if (!idxs?.length) {
      throw Object.assign(new Error(`Product not on this purchase order: ${recv.productName || pid}`), {
        statusCode: 400,
      });
    }
    let left = qty;
    for (const i of idxs) {
      if (left <= 0) break;
      const rem = remainingPoQty(next[i]);
      if (rem <= 0) continue;
      const take = Math.min(rem, left);
      next[i] = {
        ...next[i],
        receivedQty: Math.max(0, Number(next[i].receivedQty) || 0) + take,
      };
      left -= take;
    }
    if (left > 0.001) {
      throw Object.assign(
        new Error(
          `${recv.productName || pid}: receive exceeds remaining PO qty (extra ${left})`
        ),
        { statusCode: 400 }
      );
    }
  }
  return next;
}
