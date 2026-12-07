-- Migration 0108: Lower tenant 'bsc' daily AI chat token limit from default 150,000 to 20,000
-- when still at the initial 150,000 default (preserves any later custom adjustment).
UPDATE tenant_config
SET analytics_chat_daily_token_limit = 20000,
    updated_at = datetime('now')
WHERE tenant_id = 'bsc'
  AND analytics_chat_daily_token_limit = 150000
  AND NOT EXISTS (
    SELECT 1 FROM tenant_lifecycle l
    WHERE l.tenant_id = tenant_config.tenant_id AND l.state <> 'active'
  );
