-- Only new orders with a server-verified LINE owner join this workflow.
ALTER TABLE orders ADD COLUMN takeaway_add_on_owner TEXT;

CREATE TABLE takeaway_add_ons (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  order_key TEXT NOT NULL REFERENCES orders(key) ON DELETE CASCADE,
  operation_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  submitted_revision INTEGER NOT NULL,
  decision_revision INTEGER,
  input_json TEXT NOT NULL CHECK (json_valid(input_json)),
  round_json TEXT NOT NULL CHECK (json_valid(round_json)),
  state TEXT NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','ACCEPTED','DECLINED')),
  round_number INTEGER,
  reason TEXT,
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  print_state TEXT CHECK (print_state IN ('QUEUED','CLAIMED','SENT','UNKNOWN')),
  print_claim TEXT,
  print_device TEXT,
  print_claimed_at INTEGER,
  UNIQUE (tenant_id, operation_id),
  UNIQUE (tenant_id, order_key, round_number)
);
CREATE UNIQUE INDEX takeaway_one_pending ON takeaway_add_ons(tenant_id, order_key) WHERE state='PENDING';
CREATE INDEX takeaway_requests_by_order ON takeaway_add_ons(tenant_id, order_key, created_at DESC);
CREATE INDEX takeaway_print_queue ON takeaway_add_ons(tenant_id, print_state, decided_at) WHERE print_state IS NOT NULL;

CREATE TABLE takeaway_pos_devices (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  label TEXT NOT NULL,
  pairing_hash TEXT UNIQUE,
  pairing_expires_at INTEGER NOT NULL,
  token_hash TEXT UNIQUE,
  expires_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX takeaway_pos_devices_by_tenant ON takeaway_pos_devices(tenant_id, id);

CREATE TRIGGER takeaway_submit_guard BEFORE INSERT ON takeaway_add_ons BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM orders o WHERE o.key=NEW.order_key AND o.tenant_id=NEW.tenant_id
      AND o.revision=NEW.submitted_revision AND o.takeaway_add_on_owner IS NOT NULL
      AND o.dining_option='takeaway' AND o.status IN ('NEW','ACCEPTED')
      AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.tenant_id=o.tenant_id AND p.order_key=o.key)
  ) THEN RAISE(ABORT,'TAKEAWAY_CONFLICT') END;
END;

CREATE TRIGGER takeaway_decision_guard BEFORE UPDATE OF state ON takeaway_add_ons
WHEN NEW.decision_revision IS NOT NULL AND NEW.state <> 'PENDING' BEGIN
  SELECT CASE WHEN OLD.state<>'PENDING' OR NOT EXISTS (
    SELECT 1 FROM orders o WHERE o.key=NEW.order_key AND o.tenant_id=NEW.tenant_id
      AND o.revision=NEW.decision_revision AND o.takeaway_add_on_owner IS NOT NULL
      AND (o.status='ACCEPTED' OR (NEW.state='DECLINED' AND o.status='NEW'))
      AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.tenant_id=o.tenant_id AND p.order_key=o.key)
  ) THEN RAISE(ABORT,'TAKEAWAY_CONFLICT') END;
END;

CREATE TRIGGER takeaway_request_version AFTER INSERT ON takeaway_add_ons BEGIN
  UPDATE orders SET revision=revision+1, updated_at=strftime('%Y-%m-%d %H:%M:%f','now')
    WHERE key=NEW.order_key AND tenant_id=NEW.tenant_id;
END;

CREATE TRIGGER takeaway_decision_version AFTER UPDATE OF state ON takeaway_add_ons
WHEN NEW.decision_revision IS NOT NULL AND NEW.state <> OLD.state BEGIN
  UPDATE orders SET revision=revision+1, updated_at=strftime('%Y-%m-%d %H:%M:%f','now')
    WHERE key=NEW.order_key AND tenant_id=NEW.tenant_id;
END;

CREATE TRIGGER takeaway_status_guard BEFORE UPDATE ON orders
WHEN OLD.takeaway_add_on_owner IS NOT NULL BEGIN
  SELECT CASE WHEN NEW.status<>OLD.status AND NEW.status IN ('DONE','PICKED_UP','PAID')
    AND EXISTS (SELECT 1 FROM takeaway_add_ons a WHERE a.tenant_id=OLD.tenant_id AND a.order_key=OLD.key AND a.state='PENDING')
    THEN RAISE(ABORT,'TAKEAWAY_PENDING') END;
  SELECT CASE WHEN NEW.detail_revision=OLD.detail_revision AND (
    NEW.total_amount IS NOT OLD.total_amount OR NEW.order_content IS NOT OLD.order_content
  ) THEN RAISE(ABORT,'TAKEAWAY_CONFLICT') END;
END;

CREATE TRIGGER takeaway_status_version AFTER UPDATE OF status ON orders
WHEN OLD.takeaway_add_on_owner IS NOT NULL AND NEW.status<>OLD.status BEGIN
  UPDATE orders SET revision=revision+1, updated_at=strftime('%Y-%m-%d %H:%M:%f','now')
    WHERE key=OLD.key AND tenant_id=OLD.tenant_id;
  UPDATE takeaway_add_ons SET state='DECLINED', reason='ORDER_CHANGED',
      decided_at=CAST(unixepoch('now') AS INTEGER)*1000
    WHERE order_key=OLD.key AND tenant_id=OLD.tenant_id AND state='PENDING'
      AND NEW.status NOT IN ('NEW','ACCEPTED');
END;

CREATE TRIGGER takeaway_no_legacy_append BEFORE INSERT ON order_detail_snapshots
WHEN NEW.operation_kind='append'
 AND EXISTS (SELECT 1 FROM orders WHERE key=NEW.order_key AND tenant_id=NEW.tenant_id AND takeaway_add_on_owner IS NOT NULL)
 AND NOT EXISTS (SELECT 1 FROM takeaway_add_ons
   WHERE id=NEW.operation_id AND order_key=NEW.order_key AND tenant_id=NEW.tenant_id AND state='ACCEPTED')
BEGIN SELECT RAISE(ABORT,'TAKEAWAY_USE_ADD_ON'); END;

-- Status changes from POS or LINE also close an outstanding request. Its LINE
-- notification must survive a Worker timeout, just like a manual decision.
CREATE TRIGGER takeaway_status_decline_notice AFTER UPDATE OF state ON takeaway_add_ons
WHEN OLD.state='PENDING' AND NEW.state='DECLINED' AND NEW.reason='ORDER_CHANGED' BEGIN
  INSERT INTO line_order_receipts
    (id, tenant_id, order_key, user_id, flow, alt_text, contents_json, fallback_token_hash, retry_key, next_attempt_at, created_at)
  SELECT receipt_id, NEW.tenant_id, NEW.order_key, owner, 'append', message,
    json_object('type','bubble','body',json_object('type','box','layout','vertical','contents',
      json_array(json_object('type','text','text',message,'wrap',json('true'))))),
    lower(hex(randomblob(32))), receipt_id, NEW.decided_at, NEW.decided_at
  FROM (
    SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)
      ||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) AS receipt_id,
      o.takeaway_add_on_owner AS owner,
      COALESCE(o.display_key,o.key)||' · '||CASE t.locale
        WHEN 'vi' THEN 'Yêu cầu gọi thêm đã đóng vì trạng thái đơn gốc thay đổi'
        WHEN 'en' THEN 'Add-on closed because the original order status changed'
        ELSE '原訂單狀態已變更，加點申請已關閉' END AS message
    FROM orders o JOIN tenant_config t ON t.tenant_id=o.tenant_id
    WHERE o.key=NEW.order_key AND o.tenant_id=NEW.tenant_id
  );
END;
