/**
 * Convert stored pack+loose on-hand into base Pcs (tablets).
 * Run once via schema v9 — applying it again would multiply already-converted Pcs.
 */
import { resolveUnitsPerPack, toBaseQty } from '../looseStock.js';
import { queryRaw, executeRaw } from '../utils/rawSql.js';

export async function convertOnHandToBaseUnits(prisma) {
  const products = await queryRaw(
    prisma,
    `SELECT id, stock, loose_qty, units_per_pack, unit, pack_size FROM products`
  );
  for (const p of products || []) {
    const pack = resolveUnitsPerPack(p);
    const strips = Number(p.stock) || 0;
    const loose = Number(p.loose_qty) || 0;
    if (pack > 1) {
      const pcs = toBaseQty(strips, loose, pack);
      if (pcs === strips && loose === 0) continue;
      await executeRaw(
        prisma,
        `UPDATE products SET stock = ?, loose_qty = 0 WHERE id = ?`,
        pcs,
        p.id
      );
    } else if (loose > 0) {
      await executeRaw(
        prisma,
        `UPDATE products SET stock = ?, loose_qty = 0 WHERE id = ?`,
        strips + loose,
        p.id
      );
    }
  }

  const batches = await queryRaw(
    prisma,
    `SELECT b.id, b.quantity, b.loose_qty, p.units_per_pack, p.unit, p.pack_size
     FROM product_batches b
     INNER JOIN products p ON p.id = b.product_id`
  );
  for (const b of batches || []) {
    const pack = resolveUnitsPerPack(b);
    const strips = Number(b.quantity) || 0;
    const loose = Number(b.loose_qty) || 0;
    if (pack > 1) {
      const pcs = toBaseQty(strips, loose, pack);
      if (pcs === strips && loose === 0) continue;
      await executeRaw(
        prisma,
        `UPDATE product_batches SET quantity = ?, loose_qty = 0 WHERE id = ?`,
        pcs,
        b.id
      );
    } else if (loose > 0) {
      await executeRaw(
        prisma,
        `UPDATE product_batches SET quantity = ?, loose_qty = 0 WHERE id = ?`,
        strips + loose,
        b.id
      );
    }
  }
}
