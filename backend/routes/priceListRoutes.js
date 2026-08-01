/**
 * Bulk price list updates.
 */
import { canPerformAction } from '../permissions.js';
import { collectChanges, withChangesMeta, changesSummarySuffix } from '../auditDiff.js';
import { nowSqlText } from '../utils/nowSqlText.js';

export function registerPriceListRoutes(app, {
  attachUser,
  requireAction,
  canPerformAction,
  stockService,
  writeAudit,
}) {

  // ---------- Price list bulk update ----------
  app.put('/api/price-list', attachUser, requireAction('priceList.update'), async (req, res) => {
    try {
      const updates = Array.isArray(req.body?.updates) ? req.body.updates : [];
      if (!updates.length) return res.status(400).json({ error: 'No price updates provided' });

      if (!stockService) {
        return res.status(500).json({ error: 'Stock service unavailable' });
      }

      const canSetCost =
        req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');

      const changed = await stockService.transaction(async (ops) => {
        const tx = ops.client;
        let count = 0;
        const priceChanges = [];
        for (const u of updates) {
          if (!u.productId) continue;
          const product = await tx.products.findUnique({ where: { id: u.productId } });
          if (!product) continue;

          let cost = product.cost_price;
          if (canSetCost && u.costPrice != null && u.costPrice !== '') {
            cost = Number(u.costPrice);
          }
          const sell =
            u.sellingPrice != null && u.sellingPrice !== ''
              ? Number(u.sellingPrice)
              : product.selling_price;
          const wholesale =
            u.wholesalePrice != null && u.wholesalePrice !== ''
              ? Number(u.wholesalePrice)
              : product.wholesale_price;

          if ([cost, sell, wholesale].some((n) => Number.isNaN(n))) {
            throw new Error('Invalid price value');
          }
          if (cost < 0 || sell < 0 || wholesale < 0) {
            throw new Error('Prices cannot be negative');
          }

          const itemChanges = collectChanges(
            {
              costPrice: product.cost_price,
              sellingPrice: product.selling_price,
              wholesalePrice: product.wholesale_price,
            },
            {
              costPrice: cost,
              sellingPrice: sell,
              wholesalePrice: wholesale,
            }
          );
          if (!itemChanges.length) continue;

          await tx.products.update({
            where: { id: u.productId },
            data: { cost_price: cost, selling_price: sell, wholesale_price: wholesale, updated_at: nowSqlText() },
          });
          count += 1;
          for (const c of itemChanges) {
            priceChanges.push({
              field: `${product.sku || product.name}.${c.field}`,
              from: c.from,
              to: c.to,
            });
          }
        }
        return { count, priceChanges };
      });
      await writeAudit(req, {
        action: 'update',
        entity: 'price_list',
        entityId: null,
        summary: `Updated price list (${changed.count} item(s))${changesSummarySuffix(changed.priceChanges)}`,
        meta: withChangesMeta({ changed: changed.count }, changed.priceChanges),
      });
      res.json({ message: `Updated ${changed.count} item(s)`, changed: changed.count });
    } catch (error) {
      const status = /negative|Invalid price/i.test(error.message || '') ? 400 : 500;
      res.status(status).json({ error: error.message });
    }
  });

}
