function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Prisma-backed settings persistence. API mapping/sanitization stays in the
 * route layer; this repository only owns database reads and writes.
 */
export function createSettingsRepository(prisma) {
  return {
    getInvoiceSettings() {
      return prisma.invoice_settings.findFirst();
    },

    getInvoiceSettingsById(id) {
      return prisma.invoice_settings.findUnique({ where: { id } });
    },

    createInvoiceSettings(data) {
      return prisma.invoice_settings.create({ data });
    },

    updateInvoiceSettings(id, data) {
      return prisma.invoice_settings.update({
        where: { id },
        data: {
          ...data,
          updated_at: nowSqlText(),
        },
      });
    },

    getAboutSettings() {
      return prisma.about_settings.findFirst();
    },

    getAboutSettingsById(id) {
      return prisma.about_settings.findUnique({ where: { id } });
    },

    updateAboutSettings(id, data) {
      return prisma.about_settings.update({
        where: { id },
        data: {
          ...data,
          updated_at: nowSqlText(),
        },
      });
    },
  };
}
