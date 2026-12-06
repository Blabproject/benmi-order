-- Backfill legacy values, including archived tenant configs, in this migration transaction.
DROP TRIGGER lifecycle_tenant_config_update;

UPDATE tenant_config
SET dine_in_table_mode = 'required'
WHERE dine_in_table_mode = 'optional';

CREATE TRIGGER lifecycle_tenant_config_update BEFORE UPDATE ON tenant_config
WHEN EXISTS(SELECT 1 FROM tenant_lifecycle WHERE tenant_id=NEW.tenant_id AND state<>'active') OR EXISTS(SELECT 1 FROM tenant_lifecycle WHERE tenant_id=OLD.tenant_id AND state<>'active')
BEGIN SELECT RAISE(ABORT,'TENANT_DELETED'); END;

CREATE TRIGGER tenant_config_dine_in_table_mode_insert BEFORE INSERT ON tenant_config
WHEN NEW.dine_in_table_mode NOT IN ('required', 'none')
BEGIN SELECT RAISE(ABORT, 'INVALID_DINE_IN_TABLE_MODE'); END;

CREATE TRIGGER tenant_config_dine_in_table_mode_update BEFORE UPDATE OF dine_in_table_mode ON tenant_config
WHEN NEW.dine_in_table_mode NOT IN ('required', 'none')
BEGIN SELECT RAISE(ABORT, 'INVALID_DINE_IN_TABLE_MODE'); END;
