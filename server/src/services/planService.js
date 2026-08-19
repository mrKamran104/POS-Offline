import crypto from 'crypto';
import { query } from '../db/pool.js';
import {
  clampValidationPeriodDays,
  DEFAULT_VALIDATION_PERIOD_DAYS,
  CUSTOM_PLAN_SLUG,
  isCustomPlanSlug,
  parseMaxDevices,
} from './licenseKey.js';

export const DEFAULT_PLANS = [
  {
    slug: 'starter',
    name: 'Starter',
    maxDevices: 1,
    validationPeriodDays: 14,
    description: '1 PC (main till), 14-day validation window',
    sortOrder: 10,
  },
  {
    slug: 'standard',
    name: 'Standard',
    maxDevices: 2,
    validationPeriodDays: 30,
    description: '2 PCs (main + extra till), 30-day validation window',
    sortOrder: 20,
  },
  {
    slug: 'professional',
    name: 'Professional',
    maxDevices: 5,
    validationPeriodDays: 30,
    description: '5 PCs, 30-day validation window',
    sortOrder: 30,
  },
  {
    slug: 'enterprise',
    name: 'Enterprise',
    maxDevices: 10,
    validationPeriodDays: 30,
    description: '10 PCs, 30-day validation window',
    sortOrder: 40,
  },
];

export function slugifyPlanName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

/** Prefer explicit slug, then name; never return empty (non-Latin names get random slug). */
export function ensurePlanSlug(name, slug) {
  const fromSlug = slugifyPlanName(slug);
  if (fromSlug) return fromSlug;
  const fromName = slugifyPlanName(name);
  if (fromName) return fromName;
  return `plan-${crypto.randomBytes(4).toString('hex')}`;
}

export function formatPlan(row) {
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    maxDevices: row.max_devices,
    validationPeriodDays: row.validation_period_days,
    description: row.description || '',
    isActive: row.is_active,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function ensurePlansReady() {
  await query(`
    CREATE TABLE IF NOT EXISTS license_plans (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      max_devices INT NOT NULL DEFAULT 1 CHECK (max_devices >= 1),
      validation_period_days INT NOT NULL DEFAULT 30,
      description TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      sort_order INT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await query(`
    CREATE INDEX IF NOT EXISTS idx_license_plans_active
    ON license_plans(is_active, sort_order)
  `);
  // Reserved slug "custom" is for per-license overrides — rename any colliding plan row
  const clash = await query(
    `SELECT id FROM license_plans WHERE lower(slug) = $1 LIMIT 1`,
    [CUSTOM_PLAN_SLUG]
  );
  if (clash.rows.length) {
    const legacySlug = `custom-legacy-${String(clash.rows[0].id).slice(0, 8)}`;
    await query(
      `UPDATE license_plans
       SET slug = $2,
           name = CASE WHEN name ILIKE 'custom' THEN 'Custom (legacy template)' ELSE name END,
           is_active = false,
           updated_at = NOW()
       WHERE id = $1`,
      [clash.rows[0].id, legacySlug]
    );
  }
  await ensureDefaultPlans();
}

export async function ensureDefaultPlans() {
  for (const plan of DEFAULT_PLANS) {
    await query(
      `INSERT INTO license_plans (slug, name, max_devices, validation_period_days, description, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (slug) DO NOTHING`,
      [
        plan.slug,
        plan.name,
        plan.maxDevices,
        plan.validationPeriodDays,
        plan.description,
        plan.sortOrder,
      ]
    );
  }
}

export async function listPlans({ includeInactive = false } = {}) {
  const result = includeInactive
    ? await query(
        `SELECT * FROM license_plans
         WHERE lower(slug) != $1
         ORDER BY sort_order ASC, name ASC`,
        [CUSTOM_PLAN_SLUG]
      )
    : await query(
        `SELECT * FROM license_plans
         WHERE is_active = true AND lower(slug) != $1
         ORDER BY sort_order ASC, name ASC`,
        [CUSTOM_PLAN_SLUG]
      );
  return result.rows.map(formatPlan);
}

export async function getPlanById(id) {
  const result = await query('SELECT * FROM license_plans WHERE id = $1', [id]);
  return formatPlan(result.rows[0]);
}

export async function getPlanBySlug(slug) {
  if (isCustomPlanSlug(slug)) return null;
  const result = await query('SELECT * FROM license_plans WHERE slug = $1', [slug]);
  return formatPlan(result.rows[0]);
}

export async function createPlan({
  name,
  slug,
  maxDevices,
  validationPeriodDays,
  description,
  sortOrder,
}) {
  const planName = String(name || '').trim();
  if (!planName) {
    const err = new Error('Plan name is required');
    err.status = 400;
    throw err;
  }

  const planSlug = ensurePlanSlug(planName, slug);
  if (isCustomPlanSlug(planSlug)) {
    const err = new Error(
      `"${CUSTOM_PLAN_SLUG}" is reserved for per-license custom limits. Choose another slug.`
    );
    err.status = 400;
    throw err;
  }
  const devices = parseMaxDevices(maxDevices ?? 1);
  const days = clampValidationPeriodDays(
    validationPeriodDays ?? DEFAULT_VALIDATION_PERIOD_DAYS
  );

  try {
    const result = await query(
      `INSERT INTO license_plans
         (slug, name, max_devices, validation_period_days, description, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        planSlug,
        planName,
        devices,
        days,
        description?.trim() || null,
        Number.isFinite(Number(sortOrder)) ? Math.round(Number(sortOrder)) : 100,
      ]
    );
    return formatPlan(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') {
      const err = new Error('A plan with this slug already exists');
      err.status = 400;
      throw err;
    }
    throw error;
  }
}

export async function updatePlan(id, body) {
  const existing = await getPlanById(id);
  if (!existing) {
    const err = new Error('Plan not found');
    err.status = 404;
    throw err;
  }

  const nextName =
    body.name != null ? String(body.name).trim() : existing.name;
  if (!nextName) {
    const err = new Error('Plan name is required');
    err.status = 400;
    throw err;
  }

  // Slug only changes when explicitly sent (non-empty). Empty/omitted keeps current slug.
  let nextSlug = existing.slug;
  if (body.slug !== undefined && String(body.slug).trim() !== '') {
    nextSlug = ensurePlanSlug(nextName, body.slug);
  }
  if (isCustomPlanSlug(nextSlug)) {
    const err = new Error(
      `"${CUSTOM_PLAN_SLUG}" is reserved for per-license custom limits. Choose another slug.`
    );
    err.status = 400;
    throw err;
  }

  const devices =
    body.maxDevices != null ? parseMaxDevices(body.maxDevices) : existing.maxDevices;
  const days =
    body.validationPeriodDays != null
      ? clampValidationPeriodDays(body.validationPeriodDays)
      : existing.validationPeriodDays;
  const description =
    body.description !== undefined
      ? String(body.description || '').trim() || null
      : existing.description || null;
  const isActive =
    body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive;
  const sortOrder =
    body.sortOrder != null && Number.isFinite(Number(body.sortOrder))
      ? Math.round(Number(body.sortOrder))
      : existing.sortOrder;

  // Refuse lowering device cap below active devices on any license using this plan
  const overLimit = await query(
    `SELECT l.id, l.customer_name,
       (SELECT COUNT(*)::int FROM license_devices d
        WHERE d.license_id = l.id AND d.status = 'active') AS active_count
     FROM licenses l
     WHERE l.plan_name = $1
       AND (SELECT COUNT(*)::int FROM license_devices d
            WHERE d.license_id = l.id AND d.status = 'active') > $2
     LIMIT 5`,
    [existing.slug, devices]
  );
  if (overLimit.rows.length) {
    const sample = overLimit.rows
      .map((r) => `${r.customer_name} (${r.active_count} active)`)
      .join(', ');
    const err = new Error(
      `Cannot set max devices to ${devices}: some licenses already have more active devices (${sample})`
    );
    err.status = 400;
    throw err;
  }

  try {
    const result = await query(
      `UPDATE license_plans SET
         slug = $2,
         name = $3,
         max_devices = $4,
         validation_period_days = $5,
         description = $6,
         is_active = $7,
         sort_order = $8,
         updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, nextSlug, nextName, devices, days, description, isActive, sortOrder]
    );
    const plan = formatPlan(result.rows[0]);

    // Cascade slug + limits to all licenses on this plan
    await query(
      `UPDATE licenses SET
         plan_name = $2,
         max_devices = $3,
         validation_period_days = $4,
         updated_at = NOW()
       WHERE plan_name = $1`,
      [existing.slug, nextSlug, devices, days]
    );

    return plan;
  } catch (error) {
    if (error.code === '23505') {
      const err = new Error('A plan with this slug already exists');
      err.status = 400;
      throw err;
    }
    throw error;
  }
}

export async function deletePlan(id) {
  const existing = await getPlanById(id);
  if (!existing) {
    const err = new Error('Plan not found');
    err.status = 404;
    throw err;
  }

  const inUse = await query(
    'SELECT COUNT(*)::int AS c FROM licenses WHERE plan_name = $1',
    [existing.slug]
  );
  if (inUse.rows[0].c > 0) {
    const result = await query(
      `UPDATE license_plans SET is_active = false, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [id]
    );
    return {
      plan: formatPlan(result.rows[0]),
      deactivated: true,
      licenseCount: inUse.rows[0].c,
    };
  }

  await query('DELETE FROM license_plans WHERE id = $1', [id]);
  return { plan: existing, deactivated: false, licenseCount: 0 };
}
