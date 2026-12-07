-- Migration 0107: Enable Owner Analytics AI Chatbot ('ai_analytics_assistant') and AI stock write permission
-- for tenant 'bsc' when not yet enabled (preserves any later manual owner toggle).
-- Existing other tenants keep their current ai_assistant_write_enabled value;
-- newly created tenants receive ai_assistant_write_enabled = 1 from application write paths.
UPDATE tenant_config
SET ai_assistant_write_enabled = CASE
      WHEN NOT EXISTS (
        SELECT 1
        FROM json_each(CASE WHEN json_valid(features) AND json_type(features) = 'array' THEN features ELSE '[]' END)
        WHERE value = 'ai_analytics_assistant'
      ) THEN 1
      ELSE ai_assistant_write_enabled
    END,
    features = CASE
      WHEN features IS NULL OR TRIM(features) = '' THEN '["ai_analytics_assistant"]'
      WHEN json_valid(features) AND json_type(features) = 'array' AND NOT EXISTS (
        SELECT 1 FROM json_each(features) WHERE value = 'ai_analytics_assistant'
      ) THEN json_insert(features, '$[#]', 'ai_analytics_assistant')
      ELSE features
    END,
    updated_at = datetime('now')
WHERE tenant_id = 'bsc'
  AND NOT EXISTS (
    SELECT 1 FROM tenant_lifecycle l
    WHERE l.tenant_id = tenant_config.tenant_id AND l.state <> 'active'
  );
