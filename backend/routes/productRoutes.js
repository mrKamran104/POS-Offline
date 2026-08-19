/**
 * Product catalog CRUD, batches, and CSV import.
 */
import { v4 as uuidv4 } from 'uuid';
import { createProductsRepository } from '../repositories/productsRepository.js';
import { nextPrefixed } from '../repositories/nextPrefixed.js';
import {
  canReadProducts,
  canPerformAction,
  stripProduct,
  stripBatch,
} from '../permissions.js';
import { resolveUnitsPerPack, toBaseQty, fromBaseQty } from '../looseStock.js';
import { isMissingExpiry } from '../expiry.js';
import { getDefaultReorderLevel } from '../stockAlerts.js';
import { importProductsCsv } from '../services/productImport.js';
import { productAuditMeta } from '../auditMeta.js';
import { collectChanges, withChangesMeta, changesSummarySuffix } from '../auditDiff.js';
import { mapProduct } from '../mappers/productMapper.js';

function parseProductTaxRate(raw) {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n * 100) / 100));
}

export function registerProductRoutes(app, {
  attachUser,
  requireAction,
  productsRepository,
  stockService,
  stockRepository,
  salesRepository,
  writeAudit,
  getCachedTemplateConfig,
}) {
  // Distinct product categories (must be before /products/:id)
  app.get('/api/products/categories', attachUser, async (req, res) => {
    try {
      if (!canReadProducts(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      res.json(await productsRepository.listDistinctCategories());
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Distinct manufacturers / companies (must be before /products/:id)
  app.get('/api/products/companies', attachUser, async (req, res) => {
    try {
      if (!canReadProducts(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      res.json(await productsRepository.listDistinctCompanies());
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get products — optional q / category / limit / offset (paged response when limit set)
  app.get('/api/products', attachUser, async (req, res) => {
    try {
      if (!canReadProducts(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }

      const q = String(req.query.q || '').trim();
      const category = String(req.query.category || '').trim();
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';

      if (!paged) {
        const products = await productsRepository.list({ q, category });
        return res.json(products.map((p) => stripProduct(mapProduct(p), req.perms)));
      }

      const pageLimit = limit || 100;
      const [total, products] = await Promise.all([
        productsRepository.count({ q, category }),
        productsRepository.list({ q, category, limit: pageLimit, offset }),
      ]);
      res.json({
        items: products.map((p) => stripProduct(mapProduct(p), req.perms)),
        total,
        limit: pageLimit,
        offset,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Product sale history (must be before /products/:id)
  app.get('/api/products/:id/sale-lines', attachUser, async (req, res) => {
    try {
      if (!canReadProducts(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const product = await productsRepository.getById(req.params.id);
      if (!product) return res.status(404).json({ error: 'Product not found' });
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 100;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const { rows, total } = await salesRepository.listProductSaleLines(req.params.id, {
        limit,
        offset,
      });
      res.json({
        productId: product.id,
        productName: product.name,
        items: rows.map((r) => ({
          invoiceId: r.invoice_id,
          invoiceNumber: r.invoice_number,
          customerName: r.customer_name,
          quantity: Number(r.quantity) || 0,
          sellingPrice: Number(r.selling_price) || 0,
          lineTotal: Number(r.line_total) || 0,
          lineDiscount: Number(r.line_discount) || 0,
          saleUnit: r.sale_unit || undefined,
          createdAt: r.created_at,
        })),
        total,
        limit,
        offset,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Get product by ID
  app.get('/api/products/:id', attachUser, async (req, res) => {
    try {
      if (!canReadProducts(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const product = await productsRepository.getById(req.params.id);
      if (!product) {
        return res.status(404).json({ error: 'Product not found' });
      }
      res.json(stripProduct(mapProduct(product), req.perms));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Create product
  app.post('/api/products', attachUser, requireAction('products.create'), async (req, res) => {
    try {
      const {
        name,
        sku,
        barcode,
        barcodeAlt,
        unit,
        company,
        genericName,
        packSize,
        unitsPerPack,
        looseQty,
        costPrice,
        sellingPrice,
        wholesalePrice,
        stock,
        reorderLevel,
        maxStock,
        category,
        location,
        description,
        batchNo,
        expiryDate,
        taxRatePercent,
      } = req.body;

      const nameVal = String(name || '').trim();
      const skuVal = String(sku || '').trim().toUpperCase();
      if (!nameVal || !skuVal) {
        return res.status(400).json({ error: 'Item name and item code are required' });
      }

      const looseQtyVal = Math.max(0, Number(looseQty) || 0);
      const unitsPerPackVal = Math.floor(Number(unitsPerPack) || 0);
      const stockVal = Math.max(0, Math.floor(Number(stock) || 0));
      const canSetCost =
        req.user.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');
      const costVal = canSetCost ? Number(costPrice) || 0 : 0;
      const sellVal = Number(sellingPrice) || 0;
      const wholeVal = canSetCost ? Number(wholesalePrice) || 0 : 0;
      if (costVal < 0 || sellVal < 0 || wholeVal < 0) {
        return res.status(400).json({ error: 'Prices cannot be negative' });
      }

      const unitVal = unit || 'Pcs';
      const unitLower = String(unitVal).toLowerCase();
      const stripLike = unitLower === 'strip' || unitLower === 'tablet' || unitLower === 'loose';
      if (stripLike && unitsPerPackVal < 2) {
        return res.status(400).json({
          error: 'Tablets per strip is required for Strip / Tablet items (e.g. 10).',
        });
      }

      if (unitsPerPackVal > 1 && looseQtyVal >= unitsPerPackVal) {
        return res.status(400).json({
          error: `Loose tablets must be less than ${unitsPerPackVal} (tablets per strip).`,
        });
      }

      const batchMode = await stockService.isBatchInventoryEnabled();
      const batchNoVal = String(batchNo || '').trim();
      if (batchMode && (stockVal > 0 || looseQtyVal > 0) && !expiryDate) {
        return res.status(400).json({
          error: 'Expiry date is required when batch tracking is on and opening stock is entered.',
        });
      }
      if (batchMode && (stockVal > 0 || looseQtyVal > 0) && !batchNoVal) {
        return res.status(400).json({
          error: 'Batch number is required when batch tracking is on and opening stock is entered.',
        });
      }

      if (await productsRepository.getBySku(skuVal)) {
        return res.status(400).json({ error: 'Item code already exists' });
      }

      const barcodeVal = barcode || '';
      const barcodeAltVal = barcodeAlt || '';
      if (barcodeVal) {
        const clash = await productsRepository.findBarcodeClash(barcodeVal);
        if (clash) {
          return res.status(400).json({ error: `Barcode already used by ${clash.sku}` });
        }
      }
      if (barcodeAltVal) {
        const clash = await productsRepository.findBarcodeClash(barcodeAltVal);
        if (clash) {
          return res.status(400).json({ error: `Alternate barcode already used by ${clash.sku}` });
        }
      }

      const id = uuidv4();
      const packSizeVal =
        packSize || (unitsPerPackVal > 1 ? `${unitsPerPackVal}'s` : '');
      const defaultReorderLevel = getDefaultReorderLevel(getCachedTemplateConfig());

      const product = await stockService.transaction(async (ops) => {
        const tx = ops.client;
        const txProductsRepository = createProductsRepository(tx);

        await txProductsRepository.create({
          id,
          name: nameVal,
          sku: skuVal,
          barcode: barcodeVal,
          barcode_alt: barcodeAltVal,
          unit: unitVal,
          company: company || '',
          generic_name: genericName || '',
          pack_size: packSizeVal,
          units_per_pack: unitsPerPackVal > 1 ? unitsPerPackVal : 0,
          loose_qty: 0,
          cost_price: costVal,
          selling_price: sellVal,
          wholesale_price: wholeVal,
          stock: unitsPerPackVal > 1 ? toBaseQty(stockVal, looseQtyVal, unitsPerPackVal) : stockVal,
          reorder_level: reorderLevel ?? defaultReorderLevel,
          max_stock: maxStock ?? 0,
          category: category || '',
          location: String(location || '').trim(),
          description: description || null,
          batch_no: batchNoVal,
          expiry_date: expiryDate || null,
          tax_rate_percent: parseProductTaxRate(taxRatePercent) ?? null,
        });

        if (batchMode && (stockVal > 0 || looseQtyVal > 0)) {
          await ops.addBatchStock({
            productId: id,
            batchNo: batchNoVal,
            expiryDate: expiryDate || null,
            quantity: stockVal,
            looseQty: looseQtyVal,
            costPrice: costVal,
          });
        }

        // Ledger opening movement so stock-ledger opening ≠ blank for master stock-in.
        if (stockVal > 0 || looseQtyVal > 0) {
          const adjId = uuidv4();
          const adjNo = await nextPrefixed(tx, 'stock_adjustments', 'adjustment_number', 'ADJ');
          await tx.stock_adjustments.create({
            data: {
              id: adjId,
              adjustment_number: adjNo,
              product_id: id,
              product_name: nameVal,
              quantity_delta: stockVal,
              loose_qty_delta: unitsPerPackVal > 1 ? looseQtyVal : 0,
              reason: 'opening',
              notes: 'Opening stock from Item Master',
            },
          });
        }

        const row = await tx.products.findUnique({ where: { id } });
        const pack = resolveUnitsPerPack(row);
        if (pack > 0) {
          return tx.products.update({ where: { id }, data: { units_per_pack: pack } });
        }
        return row;
      });

      await writeAudit(req, {
        action: 'create',
        entity: 'product',
        entityId: id,
        summary: `Created product ${nameVal} (${skuVal})`,
        meta: productAuditMeta(product),
      });

      res.status(201).json(stripProduct(mapProduct(product), req.perms));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Update product (partial-safe: missing fields keep existing values)
  app.put('/api/products/:id', attachUser, requireAction('products.edit'), async (req, res) => {
    try {
      const { id } = req.params;
      const existing = await productsRepository.getById(id);
      if (!existing) {
        return res.status(404).json({ error: 'Item not found' });
      }

      const pick = (key, column = key) =>
        req.body[key] !== undefined ? req.body[key] : existing[column];

      const canSetCost = canPerformAction(req.perms, 'view.costPrice');
      const defaultReorderLevel = getDefaultReorderLevel(getCachedTemplateConfig());

      const product = await stockService.transaction(async (ops) => {
        const tx = ops.client;
        const txProductsRepository = createProductsRepository(tx);

        const batchMode = await ops.isBatchInventoryEnabled();
        if (batchMode) await ops.pruneEmptyBatches(id);
        const hasBatches = batchMode && (await ops.getProductBatches(id, { inStockOnly: true })).length > 0;

        const name = pick('name');
        const skuRaw = pick('sku');
        const sku = skuRaw != null ? String(skuRaw).trim().toUpperCase() : existing.sku;
        const barcode = pick('barcode');
        const barcodeAlt = pick('barcodeAlt', 'barcode_alt');
        const unit = pick('unit');
        const company = pick('company');
        const genericName = pick('genericName', 'generic_name');
        const packSize = pick('packSize', 'pack_size');
        let unitsPerPackPick =
          req.body.unitsPerPack !== undefined
            ? Math.floor(Number(req.body.unitsPerPack) || 0)
            : Number(existing.units_per_pack) || 0;
        const onHandStock =
          (Number(existing.stock) || 0) > 0 || (Number(existing.loose_qty) || 0) > 0;
        if (hasBatches || onHandStock) {
          unitsPerPackPick = Number(existing.units_per_pack) || 0;
          if (
            req.body.unitsPerPack !== undefined &&
            Math.floor(Number(req.body.unitsPerPack) || 0) !== unitsPerPackPick &&
            Math.floor(Number(req.body.unitsPerPack) || 0) > 1
          ) {
            throw new Error(
              hasBatches
                ? 'Cannot change tablets per strip while batch stock exists. Use Stock Adjust.'
                : 'Cannot change tablets per strip while stock is on hand. Adjust stock to zero first.'
            );
          }
          if (req.body.unit !== undefined && String(req.body.unit) !== String(existing.unit)) {
            throw new Error(
              hasBatches
                ? 'Cannot change unit while batch stock exists.'
                : 'Cannot change unit while stock is on hand.'
            );
          }
        }
        const costPrice = canSetCost ? pick('costPrice', 'cost_price') : existing.cost_price;
        const sellingPrice = pick('sellingPrice', 'selling_price');
        const wholesalePrice = canSetCost
          ? pick('wholesalePrice', 'wholesale_price')
          : existing.wholesale_price;
        const reorderLevel = pick('reorderLevel', 'reorder_level');
        const maxStock = pick('maxStock', 'max_stock');
        const category = pick('category');
        const location =
          req.body.location !== undefined
            ? String(req.body.location || '').trim()
            : existing.location || '';
        const description = pick('description');
        const taxRateParsed = parseProductTaxRate(req.body.taxRatePercent);
        const tax_rate_percent =
          req.body.taxRatePercent !== undefined ? taxRateParsed : existing.tax_rate_percent;

        /** When batches exist, stock/batch qty is managed via Purchases & Stock Adjust — not item master. */
        const prevPack = Number(existing.units_per_pack) || 0;
        const prevSplit =
          prevPack > 1
            ? fromBaseQty(Number(existing.stock) || 0, prevPack)
            : { strips: Number(existing.stock) || 0, loose: 0 };
        const nextStock = hasBatches
          ? prevSplit.strips
          : req.body.stock !== undefined
            ? Number(req.body.stock) || 0
            : prevSplit.strips;
        const nextLoose = hasBatches
          ? prevSplit.loose
          : req.body.looseQty !== undefined
            ? Math.max(0, Number(req.body.looseQty) || 0)
            : prevSplit.loose;
        const batchNo = hasBatches ? existing.batch_no : pick('batchNo', 'batch_no');
        const expiryDate =
          hasBatches
            ? existing.expiry_date
            : req.body.expiryDate !== undefined
              ? req.body.expiryDate || null
              : existing.expiry_date;

        const stockDelta = nextStock - prevSplit.strips;
        const looseDelta = nextLoose - prevSplit.loose;
        const stockPcs =
          unitsPerPackPick > 1 ? toBaseQty(nextStock, nextLoose, unitsPerPackPick) : nextStock;

        if (sku) {
          const existingSku = await txProductsRepository.getBySku(sku);
          if (existingSku && existingSku.id !== id) {
            throw new Error('Item code already exists');
          }
        }

        const unitLower = String(unit || existing.unit || '').toLowerCase();
        const stripLike = unitLower === 'strip' || unitLower === 'tablet' || unitLower === 'loose';
        if (stripLike && unitsPerPackPick < 2) {
          throw new Error('Tablets per strip is required for Strip / Tablet items (e.g. 10).');
        }

        if (unitsPerPackPick > 1 && nextLoose >= unitsPerPackPick) {
          throw new Error(`Loose tablets must be less than ${unitsPerPackPick} (tablets per strip).`);
        }

        if (
          batchMode &&
          !hasBatches &&
          (nextStock > 0 || nextLoose > 0) &&
          isMissingExpiry(expiryDate)
        ) {
          throw new Error('Expiry date is required when batch tracking is on and opening stock is entered.');
        }
        if (
          batchMode &&
          !hasBatches &&
          (nextStock > 0 || nextLoose > 0) &&
          !String(batchNo || '').trim()
        ) {
          throw new Error('Batch number is required when batch tracking is on and opening stock is entered.');
        }

        for (const code of [barcode, barcodeAlt]) {
          const c = String(code || '').trim();
          if (!c) continue;
          const clash = await txProductsRepository.findBarcodeClash(c, id);
          if (clash) {
            throw new Error(`Barcode already used by ${clash.sku}`);
          }
        }

        await txProductsRepository.update(id, {
          name,
          sku,
          barcode: barcode || '',
          barcode_alt: barcodeAlt || '',
          unit: unit || 'Pcs',
          company: company || '',
          generic_name: genericName || '',
          pack_size: packSize || '',
          units_per_pack: unitsPerPackPick > 1 ? unitsPerPackPick : 0,
          loose_qty: 0,
          cost_price: costPrice,
          selling_price: sellingPrice,
          wholesale_price: wholesalePrice ?? 0,
          stock: hasBatches ? existing.stock : stockPcs,
          reorder_level: reorderLevel ?? existing.reorder_level ?? defaultReorderLevel,
          max_stock: maxStock ?? 0,
          category,
          location,
          description,
          batch_no: batchNo || '',
          expiry_date: expiryDate,
          tax_rate_percent,
        });

        if (batchMode && !hasBatches) {
          await ops.upsertProductOpeningBatch(id, {
            batchNo: batchNo || '',
            expiryDate,
            quantity: nextStock,
            looseQty: nextLoose,
            costPrice,
          });
        } else if (batchMode && hasBatches) {
          await ops.syncProductFromBatches(id);
        }

        // Ledger movement when master stock/loose changes (non-batch path, or first opening batch).
        if (!hasBatches && (stockDelta !== 0 || looseDelta !== 0)) {
          const adjId = uuidv4();
          const adjNo = await ops.nextAdjustmentNumber();
          const reason =
            prevSplit.strips === 0 && prevSplit.loose === 0 && (stockDelta > 0 || looseDelta > 0)
              ? 'opening'
              : 'adjustment';
          await tx.stock_adjustments.create({
            data: {
              id: adjId,
              adjustment_number: adjNo,
              product_id: id,
              product_name: name,
              quantity_delta: stockDelta,
              loose_qty_delta: unitsPerPackPick > 1 ? looseDelta : 0,
              reason,
              notes: reason === 'opening' ? 'Opening stock from Item Master' : 'Stock change from Item Master',
            },
          });
        }

        const row = await tx.products.findUnique({ where: { id } });
        const pack = resolveUnitsPerPack(row);
        if (pack > 0) {
          return tx.products.update({ where: { id }, data: { units_per_pack: pack } });
        }
        return row;
      });

      const beforeMapped = mapProduct(existing);
      const afterMapped = mapProduct(product);
      const productChanges = collectChanges(
        {
          name: existing.name,
          sku: existing.sku,
          barcode: existing.barcode,
          barcodeAlt: existing.barcode_alt,
          unit: existing.unit,
          company: existing.company,
          genericName: existing.generic_name,
          packSize: existing.pack_size,
          unitsPerPack: existing.units_per_pack,
          looseQty: beforeMapped.looseQty,
          costPrice: existing.cost_price,
          sellingPrice: existing.selling_price,
          wholesalePrice: existing.wholesale_price,
          stock: beforeMapped.stock,
          reorderLevel: existing.reorder_level,
          maxStock: existing.max_stock,
          category: existing.category,
          location: existing.location,
          description: existing.description,
          batchNo: existing.batch_no,
          expiryDate: existing.expiry_date,
        },
        {
          name: product.name,
          sku: product.sku,
          barcode: product.barcode,
          barcodeAlt: product.barcode_alt,
          unit: product.unit,
          company: product.company,
          genericName: product.generic_name,
          packSize: product.pack_size,
          unitsPerPack: product.units_per_pack,
          looseQty: afterMapped.looseQty,
          costPrice: product.cost_price,
          sellingPrice: product.selling_price,
          wholesalePrice: product.wholesale_price,
          stock: afterMapped.stock,
          reorderLevel: product.reorder_level,
          maxStock: product.max_stock,
          category: product.category,
          location: product.location,
          description: product.description,
          batchNo: product.batch_no,
          expiryDate: product.expiry_date,
        }
      );
      await writeAudit(req, {
        action: 'update',
        entity: 'product',
        entityId: id,
        summary: `Updated product ${product.name} (${product.sku})${changesSummarySuffix(productChanges)}`,
        meta: withChangesMeta(undefined, productChanges),
      });
      res.json(stripProduct(mapProduct(product), req.perms));
    } catch (error) {
      const status =
        /already exists|required|Cannot change|must be less than|Barcode already used|Loose tablets must be/i.test(
          error.message
        )
          ? 400
          : 500;
      res.status(status).json({ error: error.message });
    }
  });

  // Product batches (multi-batch inventory)
  app.get('/api/products/:id/batches', attachUser, async (req, res) => {
    try {
      if (!canReadProducts(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const product = await productsRepository.getById(req.params.id);
      if (!product) return res.status(404).json({ error: 'Item not found' });
      await stockRepository.pruneEmptyBatches(req.params.id);
      const batches = await stockRepository.listBatches(req.params.id);
      res.json(batches.map((batch) => stripBatch(batch, req.perms)));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Bulk import products from CSV (medicine master)
  app.post('/api/products/import', attachUser, async (req, res) => {
    try {
      const csv = String(req.body?.csv || '');
      if (!csv.trim()) {
        return res.status(400).json({ error: 'CSV content is required' });
      }
      const mode = req.body?.mode === 'create' ? 'create' : 'upsert';
      const isAdmin = req.user?.role === 'admin';
      const canCreate = isAdmin || canPerformAction(req.perms, 'products.create');
      const canEdit = isAdmin || canPerformAction(req.perms, 'products.edit');
      if (mode === 'create' && !canCreate) {
        return res.status(403).json({ error: 'Access denied' });
      }
      // Upsert updates existing rows — require edit; new rows in upsert still need create
      if (mode === 'upsert' && (!canCreate || !canEdit)) {
        return res.status(403).json({
          error: canCreate
            ? 'products.edit required for upsert import'
            : 'Access denied',
        });
      }
      const defaultReorder = getDefaultReorderLevel(getCachedTemplateConfig());
      const result = await importProductsCsv(stockService, csv, {
        mode,
        uuidv4,
        canViewCost: canPerformAction(req.perms, 'view.costPrice'),
        defaultReorder,
      });
      if (result.created + result.updated > 0) {
        await writeAudit(req, {
          action: 'import',
          entity: 'product',
          entityId: null,
          summary: `Imported products: ${result.created} created, ${result.updated} updated`,
          meta: { created: result.created, updated: result.updated, skipped: result.skipped },
        });
      }
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Delete product
  app.delete('/api/products/:id', attachUser, requireAction('products.delete'), async (req, res) => {
    try {
      const existing = await productsRepository.getById(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Item not found' });
      }
      const id = req.params.id;
      const refs = await productsRepository.countJsonItemRefs(id);
      const pack = resolveUnitsPerPack(existing) || 0;
      const pcs = Number(existing.stock) || 0;
      const split = pack > 1 ? fromBaseQty(pcs, pack) : { strips: pcs, loose: 0 };
      if (pcs > 0) {
        return res.status(400).json({
          error: `Cannot delete: stock on hand (${split.strips}${split.loose ? ` + ${split.loose}t` : ''}). Adjust to zero first.`,
        });
      }
      const blockers = Object.entries(refs)
        .filter(([, n]) => n > 0)
        .map(([k, n]) => `${k}=${n}`);
      if (blockers.length) {
        return res.status(400).json({
          error: `Cannot delete: item used in history (${blockers.join(', ')})`,
        });
      }
      await productsRepository.deleteBatches(id);
      await productsRepository.deleteStockAdjustments(id);
      await productsRepository.delete(id);
      await writeAudit(req, {
        action: 'delete',
        entity: 'product',
        entityId: id,
        summary: existing
          ? `Deleted product ${existing.name} (${existing.sku})`
          : `Deleted product ${id}`,
        meta: productAuditMeta(existing),
      });
      res.json({ message: 'Product deleted successfully' });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

}
