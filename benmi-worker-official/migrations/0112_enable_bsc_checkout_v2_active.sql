-- Migration 0112: Promote tenant 'bsc' to Money Path V2 active mode ('checkout_v2').
UPDATE tenant_config
SET features = CASE
      WHEN features IS NULL OR TRIM(features) = '' THEN '["checkout_v2"]'
      WHEN json_valid(features) AND json_type(features) = 'array' AND NOT EXISTS (
        SELECT 1 FROM json_each(features) WHERE value = 'checkout_v2'
      ) THEN json_insert(features, '$[#]', 'checkout_v2')
      ELSE features
    END,
    updated_at = datetime('now')
WHERE tenant_id = 'bsc'
  AND NOT EXISTS (
    SELECT 1 FROM tenant_lifecycle l
    WHERE l.tenant_id = tenant_config.tenant_id AND l.state <> 'active'
  );
