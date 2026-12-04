-- Migration 0103: AI Assistant Write Opt-in Toggle & Guarded Pending Actions (Two-Phase Commit)

ALTER TABLE tenant_config ADD COLUMN ai_assistant_write_enabled INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS ai_pending_actions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  action_type TEXT NOT NULL,
  status TEXT NOT NULL,
  user_prompt TEXT NOT NULL,
  clef_intent TEXT NOT NULL,
  clef_confidence REAL,
  preview_json TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  before_snapshot_json TEXT,
  after_snapshot_json TEXT,
  affected_count INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  confirmed_at TEXT,
  undone_at TEXT,
  undo_expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_ai_pending_actions_tenant_status
  ON ai_pending_actions (tenant_id, status, created_at DESC);
