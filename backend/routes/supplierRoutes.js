/**
 * Supplier master data.
 */
import { v4 as uuidv4 } from 'uuid';
import { canReadSuppliers } from '../permissions.js';
import { partyAuditMeta } from '../auditMeta.js';
import { collectChanges, withChangesMeta, changesSummarySuffix } from '../auditDiff.js';

export function registerSupplierRoutes(app, {
  attachUser,
  requireAction,
  suppliersRepository,
  supplierPayables,
  writeAudit,
}) {
  // ===================== SUPPLIER ROUTES =====================

  function mapSupplier(s, extra = {}) {
    return {
      id: s.id,
      name: s.name,
      phone: s.phone || '',
      email: s.email || undefined,
      address: s.address || undefined,
      company: s.company || '',
      notes: s.notes || undefined,
      openingBalance: Number(s.opening_balance) || 0,
      createdAt: s.created_at,
      updatedAt: s.updated_at,
      ...extra,
    };
  }

  app.get('/api/suppliers', attachUser, async (req, res) => {
    try {
      if (!canReadSuppliers(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }

      const q = String(req.query.q || '').trim();
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(5000, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';
      const withStats = paged || String(req.query.stats || '') === '1';
      const STATS_CAP = 500;

      async function mapSuppliersBatched(rows, includeStats) {
        const ids = rows.map((s) => s.id);
        const [aggRows, dueMap, lockedSet] = await Promise.all([
          includeStats
            ? suppliersRepository.purchaseAggForIds(ids)
            : Promise.resolve([]),
          includeStats
            ? supplierPayables.payableBalancesForIds(rows)
            : Promise.resolve(new Map()),
          suppliersRepository.ledgerActivityIds(ids),
        ]);
        const aggMap = new Map(aggRows.map((r) => [r.sid, r]));
        return rows.map((s) => {
          const st = aggMap.get(s.id);
          return mapSupplier(s, {
            openingLocked: lockedSet.has(s.id),
            ...(includeStats
              ? {
                  due: dueMap.get(s.id) ?? 0,
                  bills: Number(st?.bills) || 0,
                  purchaseAmount: Number(st?.amount) || 0,
                  lastPurchaseAt: st?.lastAt || undefined,
                }
              : {}),
          });
        });
      }

      if (!paged) {
        const rows = await suppliersRepository.list({ q });
        return res.json(rows.map((s) => mapSupplier(s)));
      }

      const pageLimit = Math.min(STATS_CAP, limit || 100);
      const [total, rows] = await Promise.all([
        suppliersRepository.count({ q }),
        suppliersRepository.list({ q, limit: pageLimit, offset }),
      ]);
      const items = withStats
        ? await mapSuppliersBatched(rows, true)
        : rows.map((s) => mapSupplier(s));

      let summary = { total, withPurchases: 0, totalPurchases: 0, totalDue: 0 };
      if (withStats) {
        summary = await suppliersRepository.summaryWithPurchases({ q });
        if (!summary.total) summary.total = total;
        const dueRows = await suppliersRepository.list({ q });
        const dueMap = await supplierPayables.payableBalancesForIds(dueRows);
        let totalDue = 0;
        for (const s of dueRows) totalDue += dueMap.get(s.id) || 0;
        summary.totalDue = Math.round(totalDue * 100) / 100;
      }

      res.json({
        items,
        total,
        limit: pageLimit,
        offset,
        summary,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/suppliers/:id', attachUser, async (req, res) => {
    try {
      if (!canReadSuppliers(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const row = await suppliersRepository.getById(req.params.id);
      if (!row) return res.status(404).json({ error: 'Supplier not found' });
      res.json(
        mapSupplier(row, {
          openingLocked: await supplierPayables.supplierHasLedgerActivity(row.id),
          due: await supplierPayables.supplierPayableBalance(row.id),
        })
      );
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/suppliers', attachUser, requireAction('suppliers.create'), async (req, res) => {
    try {
      const { name, phone, email, address, company, notes, openingBalance } = req.body;
      if (!name?.trim() || !phone?.trim()) {
        return res.status(400).json({ error: 'Supplier name and phone are required' });
      }
      const phoneTrim = phone.trim();
      const nameTrim = name.trim();
      if (await suppliersRepository.phoneTaken(phoneTrim)) {
        return res.status(400).json({ error: 'A supplier with this phone already exists' });
      }
      const dupName = await suppliersRepository.findByNameInsensitive(nameTrim);
      if (dupName) {
        return res.status(400).json({ error: 'A supplier with this name already exists' });
      }
      const opening = Math.max(0, Number(openingBalance) || 0);
      if (opening > 0 && req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Only admin can set supplier opening balance' });
      }
      const id = uuidv4();
      const created = await suppliersRepository.create({
        id,
        name: nameTrim,
        phone: phoneTrim,
        email: email?.trim() || null,
        address: address?.trim() || null,
        company: company?.trim() || '',
        notes: notes?.trim() || null,
        opening_balance: opening,
      });
      await writeAudit(req, {
        action: 'create',
        entity: 'supplier',
        entityId: id,
        summary: `Supplier created: ${nameTrim}`,
        meta: partyAuditMeta(created, 'supplier'),
      });

      res.status(201).json(mapSupplier(created));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/suppliers/:id', attachUser, requireAction('suppliers.edit'), async (req, res) => {
    try {
      const { id } = req.params;
      const existing = await suppliersRepository.getById(id);
      if (!existing) return res.status(404).json({ error: 'Supplier not found' });

      const nameRaw = req.body.name !== undefined ? req.body.name : existing.name;
      const phoneRaw = req.body.phone !== undefined ? req.body.phone : existing.phone;
      const name = typeof nameRaw === 'string' ? nameRaw.trim() : '';
      const phone = typeof phoneRaw === 'string' ? phoneRaw.trim() : '';
      if (!name || !phone) {
        return res.status(400).json({ error: 'Supplier name and phone are required' });
      }

      if (await suppliersRepository.phoneTaken(phone, id)) {
        return res.status(400).json({ error: 'A supplier with this phone already exists' });
      }
      const dupName = await suppliersRepository.findByNameInsensitive(name, id);
      if (dupName) {
        return res.status(400).json({ error: 'A supplier with this name already exists' });
      }

      const email =
        req.body.email !== undefined
          ? req.body.email?.trim() || null
          : existing.email;
      const address =
        req.body.address !== undefined
          ? req.body.address?.trim() || null
          : existing.address;
      const company =
        req.body.company !== undefined
          ? req.body.company?.trim() || ''
          : existing.company;
      const notes =
        req.body.notes !== undefined ? req.body.notes?.trim() || null : existing.notes;
      const prevOpening = Number(existing.opening_balance) || 0;
      let opening = prevOpening;
      if (req.body.openingBalance !== undefined) {
        const nextOpening = Math.max(0, Number(req.body.openingBalance) || 0);
        if (Math.abs(nextOpening - prevOpening) > 0.001 && req.user?.role !== 'admin') {
          return res.status(403).json({ error: 'Only admin can change supplier opening balance' });
        }
        if (
          Math.abs(nextOpening - prevOpening) > 0.001 &&
          (await supplierPayables.supplierHasLedgerActivity(id))
        ) {
          return res.status(400).json({
            error:
              'Opening balance is locked after purchases, returns, or payments. Use a supplier payment / return instead.',
          });
        }
        opening = nextOpening;
      }

      const updated = await suppliersRepository.update(id, {
        name,
        phone,
        email,
        address,
        company: company || '',
        notes,
        opening_balance: opening,
      });
      if (name !== existing.name) {
        await suppliersRepository.syncRelatedSupplierNames(id, name);
      }

      const supplierChanges = collectChanges(
        {
          name: existing.name,
          phone: existing.phone,
          email: existing.email,
          address: existing.address,
          company: existing.company,
          notes: existing.notes,
          openingBalance: existing.opening_balance,
        },
        {
          name,
          phone,
          email,
          address,
          company: company || '',
          notes,
          openingBalance: opening,
        }
      );
      await writeAudit(req, {
        action: 'update',
        entity: 'supplier',
        entityId: id,
        summary: `Supplier updated: ${name}${changesSummarySuffix(supplierChanges)}`,
        meta: withChangesMeta(undefined, supplierChanges),
      });
      res.json(mapSupplier(updated));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/suppliers/:id', attachUser, requireAction('suppliers.delete'), async (req, res) => {
    try {
      const existing = await suppliersRepository.getById(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Supplier not found' });

      const { purchaseCount, returnCount, paymentCount } =
        await suppliersRepository.deleteBlockers(req.params.id);
      const due = await supplierPayables.supplierPayableBalance(req.params.id);
      if (purchaseCount > 0 || returnCount > 0 || paymentCount > 0 || Math.abs(due) > 0.001) {
        return res.status(400).json({
          error: `Cannot delete supplier with history (purchases ${purchaseCount}, returns ${returnCount}, payments ${paymentCount}, due ${due}). Clear payables first or keep the master for records.`,
        });
      }

      await suppliersRepository.delete(req.params.id);
      await writeAudit(req, {
        action: 'delete',
        entity: 'supplier',
        entityId: req.params.id,
        summary: `Supplier deleted: ${existing.name}`,
        meta: partyAuditMeta(existing, 'supplier'),
      });
      res.json({ message: 'Supplier deleted successfully' });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

}
