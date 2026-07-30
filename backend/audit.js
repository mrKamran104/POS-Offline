/**
 * Best-effort audit logging — never throw into business handlers.
 */
export function createAuditService(auditRepository) {
  return async function writeAudit(req, { action, entity, entityId, summary, meta } = {}) {
    try {
      if (!auditRepository || !action || !entity || !summary) return;
      const user = req?.user;
      await auditRepository.insert({ user, action, entity, entityId, summary, meta });
    } catch (err) {
      console.error('audit write failed:', err?.message || err);
    }
  };
}
