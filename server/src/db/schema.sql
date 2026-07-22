-- Payilo License Platform v2 — commercial multi-device licensing

CREATE TABLE IF NOT EXISTS admin_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT,
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Commercial license (1 license = X devices)
CREATE TABLE IF NOT EXISTS licenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  license_key TEXT UNIQUE NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT,
  customer_phone TEXT,
  plan_name TEXT NOT NULL DEFAULT 'standard',
  max_devices INT NOT NULL DEFAULT 1,
  validation_period_days INT NOT NULL DEFAULT 30,
  current_validation_until TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'blocked', 'expired')),
  token_epoch INT NOT NULL DEFAULT 1,
  blocked_at TIMESTAMPTZ,
  blocked_reason TEXT,
  notes TEXT,
  first_activated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_licenses_key ON licenses(license_key);
CREATE INDEX IF NOT EXISTS idx_licenses_status ON licenses(status);

-- Admin-defined license plans (limits enforced on create)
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
);

CREATE INDEX IF NOT EXISTS idx_license_plans_active ON license_plans(is_active, sort_order);

-- Devices bound to a license
CREATE TABLE IF NOT EXISTS license_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  license_id UUID NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  fingerprint_hash TEXT NOT NULL,
  device_label TEXT,
  hostname TEXT,
  platform TEXT,
  app_version TEXT,
  fingerprint_meta JSONB DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'deactivated')),
  activated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deactivated_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ DEFAULT NOW(),
  last_validated_at TIMESTAMPTZ,
  UNIQUE (license_id, device_id)
);

CREATE INDEX IF NOT EXISTS idx_license_devices_license ON license_devices(license_id);
CREATE INDEX IF NOT EXISTS idx_license_devices_status ON license_devices(license_id, status);

-- Online validation / renewal check-ins
CREATE TABLE IF NOT EXISTS validation_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  license_id UUID NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  validated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  previous_validation_until TIMESTAMPTZ,
  new_validation_until TIMESTAMPTZ,
  result TEXT NOT NULL CHECK (result IN ('success', 'blocked', 'rejected', 'extended')),
  client_ip TEXT,
  details JSONB DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_validation_license ON validation_history(license_id, validated_at DESC);

-- Admin-initiated device transfers
CREATE TABLE IF NOT EXISTS device_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  license_id UUID NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
  old_device_id TEXT NOT NULL,
  new_device_id TEXT,
  old_fingerprint_hash TEXT,
  new_fingerprint_hash TEXT,
  transferred_by UUID REFERENCES admin_users(id),
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'completed'
    CHECK (status IN ('pending', 'completed', 'cancelled')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transfers_license ON device_transfers(license_id);

-- License lifecycle events (activation, renewal, block, etc.)
CREATE TABLE IF NOT EXISTS license_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  license_id UUID NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  device_id TEXT,
  admin_id UUID REFERENCES admin_users(id),
  details JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_license_events_license ON license_events(license_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_license_events_type ON license_events(event_type);

-- Admin audit trail
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES admin_users(id),
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  details JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
