-- Migration 0104: Per-tenant AI token usage limits (daily & monthly), voice quota, and daily usage ledger.
ALTER TABLE tenant_config ADD COLUMN analytics_chat_daily_token_limit INTEGER NOT NULL DEFAULT 150000;
ALTER TABLE tenant_config ADD COLUMN analytics_chat_monthly_token_limit INTEGER NOT NULL DEFAULT 2000000;
ALTER TABLE tenant_config ADD COLUMN analytics_chat_voice_daily_quota INTEGER NOT NULL DEFAULT 100;

CREATE TABLE IF NOT EXISTS ai_tenant_usage_daily (
  tenant_id TEXT NOT NULL,
  usage_date TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  request_count INTEGER NOT NULL DEFAULT 0,
  rejected_count INTEGER NOT NULL DEFAULT 0,
  voice_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (tenant_id, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_ai_tenant_usage_daily_month
  ON ai_tenant_usage_daily (tenant_id, usage_date DESC);
