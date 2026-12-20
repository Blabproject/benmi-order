-- 0113_pos_power_user_auth.sql
-- Platform-wide Power User POS authentication configuration, session auth_mode, and audit logs.

CREATE TABLE IF NOT EXISTS platform_power_user_auth (
  id TEXT PRIMARY KEY CHECK (id = 'pos_power_user'),
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  hash_iterations INTEGER NOT NULL DEFAULT 100000,
  hash_version INTEGER NOT NULL DEFAULT 1,
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

ALTER TABLE staff_sessions ADD COLUMN auth_mode TEXT NOT NULL DEFAULT 'store_pin';

CREATE INDEX IF NOT EXISTS idx_staff_sessions_auth_mode_active
  ON staff_sessions (auth_mode, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS pos_power_user_audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  tenant_id TEXT,
  endpoint TEXT,
  ip_address TEXT,
  user_agent TEXT,
  actor_email TEXT,
  success INTEGER NOT NULL DEFAULT 1,
  detail_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_power_user_audit_created
  ON pos_power_user_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_power_user_audit_tenant
  ON pos_power_user_audit_logs (tenant_id, created_at DESC);
