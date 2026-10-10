/**
 * Shared migration constants and default settings seed (provider-neutral DML).
 */
export const CURRENT_SCHEMA_VERSION = 11;

export async function seedDefaultSettings(prisma, { executeRaw, queryRaw }) {
  const { v4: uuidv4 } = await import('uuid');

  const invoiceSettingsExists = await queryRaw(
    prisma,
    'SELECT COUNT(*) AS count FROM invoice_settings'
  );
  if (Number(invoiceSettingsExists[0]?.count ?? 0) === 0) {
    await executeRaw(
      prisma,
      `INSERT INTO invoice_settings (id, company_name, address, phone, email, footer_text)
       VALUES (?, ?, ?, ?, ?, ?)`,
      uuidv4(),
      'POS System',
      '',
      '',
      '',
      'Thank you for your business!'
    );
  }

  const aboutSettingsExists = await queryRaw(
    prisma,
    'SELECT COUNT(*) AS count FROM about_settings'
  );
  if (Number(aboutSettingsExists[0]?.count ?? 0) === 0) {
    await executeRaw(
      prisma,
      'INSERT INTO about_settings (id, company_description, additional_info) VALUES (?, ?, ?)',
      uuidv4(),
      'Welcome to our Point of Sale system.',
      null
    );
  }
}

export async function readCurrentSchemaVersion(prisma, getSchemaVersion) {
  const version = await getSchemaVersion(prisma);
  return version ?? CURRENT_SCHEMA_VERSION;
}
