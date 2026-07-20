import { randomUUID } from 'node:crypto';

/**
 * Best-effort audit logging — never throw into business handlers.
 */
export function writeAudit(db, req, { action, entity, entityId, summary, meta } = {}) {
  try {
    if (!db || !action || !entity || !summary) return;
    const user = req?.user;
    const id = randomUUID();
    db.prepare(
      `INSERT INTO audit_log (id, created_at, user_id, user_name, action, entity, entity_id, summary, meta)
       VALUES (?, datetime('now'), ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      user?.id || null,
      user?.full_name || user?.email || user?.id || 'system',
      String(action),
      String(entity),
      entityId != null ? String(entityId) : null,
      String(summary).slice(0, 500),
      meta != null ? JSON.stringify(meta) : null
    );
  } catch (err) {
    console.error('audit write failed:', err?.message || err);
  }
}
