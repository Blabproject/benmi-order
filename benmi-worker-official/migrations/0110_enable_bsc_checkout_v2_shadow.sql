-- Migration 0110: Enable Money Path V2 silent shadow verification ('checkout_v2_shadow')
-- for tenant 'bsc' when not already opted in to shadow or active V2.
UPDATE tenant_config
SET features = CASE
      WHEN features IS NULL OR TRIM(features) = '' THEN '["checkout_v2_shadow"]'
      WHEN json_valid(features) AND json_type(features) = 'array' AND NOT EXISTS (
        SELECT 1 FROM json_each(features) WHERE value IN ('checkout_v2_shadow', 'checkout_v2')
      ) THEN json_insert(features, '$[#]', 'checkout_v2_shadow')
      ELSE features
    END,
    updated_at = datetime('now')
WHERE tenant_id = 'bsc'
  AND NOT EXISTS (
    SELECT 1 FROM tenant_lifecycle l
    WHERE l.tenant_id = tenant_config.tenant_id AND l.state <> 'active'
  );
