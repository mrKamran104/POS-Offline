import { queryRaw } from '../utils/rawSql.js';

export function createHeldBillsRepository(prisma) {
  return {
    listForUser({ userId, isAdmin, limit = 50 } = {}) {
      if (isAdmin) {
        return queryRaw(
          prisma,
          'SELECT * FROM held_bills ORDER BY held_at DESC LIMIT ?',
          limit
        );
      }
      return queryRaw(
        prisma,
        'SELECT * FROM held_bills WHERE created_by = ? ORDER BY held_at DESC LIMIT ?',
        userId,
        limit
      );
    },

    getById(id) {
      return prisma.held_bills.findUnique({ where: { id } });
    },

    create(data) {
      return prisma.held_bills.create({ data });
    },

    updateLabel(id, label) {
      return prisma.held_bills.update({
        where: { id },
        data: { label },
      });
    },

    delete(id) {
      return prisma.held_bills.delete({ where: { id } });
    },
  };
}
