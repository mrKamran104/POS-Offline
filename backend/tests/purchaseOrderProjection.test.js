import { describe, expect, it } from 'vitest';
import { buildPurchaseOrderProjection } from '../purchaseOrderProjection.js';

function mockPrisma({ products = [], invoices = [], returns = [], pos = [], purchases = [] } = {}) {
  return {
    $queryRaw: async (sql) => {
      const text = String(sql?.strings?.join('?') ?? sql ?? '');
      if (text.includes('FROM products') && text.includes('units_per_pack')) {
        return products.map((p) => ({
          id: p.id,
          units_per_pack: p.unitsPerPack,
          pack_size: p.packSize,
          unit: p.unit,
        }));
      }
      if (text.includes('SELECT * FROM products')) return products;
      if (text.includes('FROM invoices')) return invoices;
      if (text.includes('FROM returns')) return returns;
      if (text.includes('FROM purchase_orders')) return pos;
      if (text.includes('FROM purchases')) return purchases;
      return [];
    },
  };
}

describe('buildPurchaseOrderProjection', () => {
  it('suggests qty from sales velocity minus stock and open PO', async () => {
    const report = await buildPurchaseOrderProjection(
      mockPrisma({
        products: [
          {
            id: 'p1',
            name: 'Panadol',
            sku: 'PAN',
            stock: 5,
            cost_price: 100,
            units_per_pack: 0,
          },
        ],
        invoices: [
          {
            items: JSON.stringify([{ productId: 'p1', quantity: 30 }]),
          },
        ],
        returns: [],
        pos: [],
        purchases: [
          {
            created_at: '2026-08-01T10:00:00Z',
            supplier_id: 's1',
            supplier_name: 'Dist A',
            items: JSON.stringify([{ productId: 'p1', quantity: 1 }]),
          },
        ],
      }),
      { lookbackDays: 15, coverDays: 15, timeZone: 'Asia/Karachi', onlyWithSales: true }
    );

    expect(report.rowCount).toBe(1);
    const row = report.rows[0];
    expect(row.soldInPeriod).toBe(30);
    expect(row.avgDaily).toBe(2);
    expect(row.stock).toBe(5);
    expect(row.suggestQty).toBe(25);
    expect(row.supplierId).toBe('s1');
    expect(report.groups[0].supplierName).toBe('Dist A');
  });

  it('subtracts open PO remaining qty', async () => {
    const report = await buildPurchaseOrderProjection(
      mockPrisma({
        products: [{ id: 'p1', name: 'A', sku: '', stock: 0, cost_price: 10 }],
        invoices: [{ items: JSON.stringify([{ productId: 'p1', quantity: 15 }]) }],
        pos: [
          {
            items: JSON.stringify([
              { productId: 'p1', quantity: 10, receivedQty: 0 },
            ]),
          },
        ],
      }),
      { lookbackDays: 15, coverDays: 15, onlyWithSales: true }
    );

    expect(report.rows[0].onOrder).toBe(10);
    expect(report.rows[0].suggestQty).toBe(5);
  });
});
