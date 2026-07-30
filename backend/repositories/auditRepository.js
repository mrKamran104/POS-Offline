import { randomUUID } from 'node:crypto';

function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

export function createAuditRepository(prisma) {
  return {
    insert({ user, action, entity, entityId, summary, meta }) {
      if (!action || !entity || !summary) return Promise.resolve();
      const id = randomUUID();
      return prisma.audit_log.create({
        data: {
          id,
          created_at: nowSqlText(),
          user_id: user?.id || null,
          user_name: user?.full_name || user?.email || user?.id || 'system',
          action: String(action),
          entity: String(entity),
          entity_id: entityId != null ? String(entityId) : null,
          summary: String(summary).slice(0, 500),
          meta: meta != null ? JSON.stringify(meta) : null,
        },
      });
    },
  };
}
