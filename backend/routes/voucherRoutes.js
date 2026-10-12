/**
 * Unified payment / receipt voucher register (supplier + customer collections).
 */

export function registerVoucherRoutes(app, {
  attachUser,
  requirePage: _requirePage,
  vouchersRepository,
}) {
  function canReadVouchers(perms) {
    const pages = perms?.pages || [];
    return pages.includes('payables') || pages.includes('credit');
  }

  app.get('/api/vouchers', attachUser, async (req, res) => {
    try {
      if (!canReadVouchers(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const q = String(req.query.q || '').trim();
      const type = String(req.query.type || '').trim().toLowerCase();
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 100;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;

      const result = await vouchersRepository.listPage({
        q,
        type: type === 'payment' || type === 'receipt' ? type : '',
        limit,
        offset,
      });
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });
}
