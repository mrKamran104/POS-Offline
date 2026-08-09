function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Prisma-backed users and sessions persistence.
 * Password hashing and permission policy stay in the service/route layer.
 */
export function createAuthRepository(prisma) {
  return {
    countUsers(role) {
      return prisma.users.count({
        where: role ? { role } : undefined,
      });
    },

    async findUserByEmailInsensitive(email) {
      const rows = await prisma.$queryRaw`
        SELECT * FROM users
        WHERE LOWER(email) = LOWER(${String(email || '')})
        LIMIT 1
      `;
      return rows[0] || null;
    },

    async findUserByUserCode(code) {
      const normalized = String(code || '').trim();
      if (!normalized) return null;
      const rows = await prisma.$queryRaw`
        SELECT * FROM users
        WHERE user_code = ${normalized}
        LIMIT 1
      `;
      return rows[0] || null;
    },

    getUserById(id) {
      return prisma.users.findUnique({ where: { id } });
    },

    listUsers() {
      return prisma.users.findMany({
        orderBy: { created_at: 'desc' },
      });
    },

    createUser(data) {
      return prisma.users.create({ data });
    },

    updateUser(id, data) {
      return prisma.users.update({
        where: { id },
        data: {
          ...data,
          updated_at: nowSqlText(),
        },
      });
    },

    deleteUser(id) {
      return prisma.users.delete({ where: { id } });
    },

    getSessionById(id) {
      return prisma.sessions.findUnique({ where: { id } });
    },

    createSession(data) {
      return prisma.sessions.create({ data });
    },

    touchSession(id) {
      return prisma.sessions.update({
        where: { id },
        data: { last_seen_at: nowSqlText() },
      });
    },

    deleteSession(id) {
      return prisma.sessions.deleteMany({ where: { id } });
    },

    deleteExpiredSessions(expiresAtOrBefore) {
      return prisma.sessions.deleteMany({
        where: { expires_at: { lte: expiresAtOrBefore } },
      });
    },

    revokeUserSessions(userId, exceptToken = null) {
      return prisma.sessions.deleteMany({
        where: {
          user_id: userId,
          ...(exceptToken ? { id: { not: exceptToken } } : {}),
        },
      });
    },
  };
}
