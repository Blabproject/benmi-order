-- Unified 4-layer order sub-orders (order_rounds) across takeaway, dine_in, delivery, and staff.
ALTER TABLE orders ADD COLUMN add_on_owner TEXT;

ALTER TABLE order_items ADD COLUMN round_id TEXT;
ALTER TABLE order_items ADD COLUMN voided_at INTEGER;
ALTER TABLE order_items ADD COLUMN void_reason TEXT;
CREATE INDEX idx_order_items_round_id ON order_items(tenant_id, round_id) WHERE round_id IS NOT NULL;

CREATE TABLE order_rounds (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  order_key TEXT NOT NULL REFERENCES orders(key) ON DELETE CASCADE,
  round_number INTEGER,
  round_type TEXT NOT NULL CHECK (round_type IN ('INITIAL', 'ADD_ON', 'STAFF_ADJUST')),
  source TEXT NOT NULL CHECK (source IN ('customer_liff', 'table_qr', 'staff_pos', 'system')),
  approval_state TEXT NOT NULL CHECK (approval_state IN ('AUTO_ACCEPTED', 'PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED')),
  kitchen_state TEXT NOT NULL DEFAULT 'WAITING_APPROVAL'
    CHECK (kitchen_state IN ('WAITING_APPROVAL', 'QUEUED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED')),
  print_state TEXT CHECK (print_state IN ('QUEUED', 'CLAIMED', 'SENT', 'UNKNOWN')),
  print_claim TEXT,
  print_device TEXT,
  print_claimed_at INTEGER,
  round_total REAL NOT NULL CHECK (round_total >= 0),
  operation_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  submitted_revision INTEGER NOT NULL DEFAULT 0,
  decision_revision INTEGER,
  input_json TEXT NOT NULL CHECK (json_valid(input_json)),
  round_json TEXT NOT NULL CHECK (json_valid(round_json)),
  reason TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  UNIQUE (tenant_id, operation_id),
  UNIQUE (tenant_id, order_key, round_number)
);

CREATE INDEX idx_order_rounds_order ON order_rounds(tenant_id, order_key, created_at);
CREATE INDEX idx_order_rounds_pending ON order_rounds(tenant_id, approval_state, created_at)
  WHERE approval_state = 'PENDING';
CREATE INDEX idx_order_rounds_print ON order_rounds(tenant_id, print_state, decided_at)
  WHERE print_state IS NOT NULL;

-- Lift the hard 1-pending-round-per-order database ceiling; limits live in tenant round policy.
DROP INDEX IF EXISTS takeaway_one_pending;

CREATE TRIGGER order_rounds_submit_guard BEFORE INSERT ON order_rounds
WHEN NEW.round_type = 'ADD_ON' AND NEW.source IN ('customer_liff', 'table_qr') BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM orders o WHERE o.key = NEW.order_key AND o.tenant_id = NEW.tenant_id
      AND o.revision = NEW.submitted_revision
      AND COALESCE(o.add_on_owner, o.takeaway_add_on_owner) IS NOT NULL
      AND o.status IN ('NEW', 'ACCEPTED')
      AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.tenant_id = o.tenant_id AND p.order_key = o.key)
  ) THEN RAISE(ABORT, 'TAKEAWAY_CONFLICT') END;
END;

CREATE TRIGGER order_rounds_decision_guard BEFORE UPDATE OF approval_state ON order_rounds
WHEN NEW.decision_revision IS NOT NULL AND NEW.approval_state IN ('ACCEPTED', 'DECLINED') BEGIN
  SELECT CASE WHEN OLD.approval_state <> 'PENDING' OR NOT EXISTS (
    SELECT 1 FROM orders o WHERE o.key = NEW.order_key AND o.tenant_id = NEW.tenant_id
      AND o.revision = NEW.decision_revision
      AND COALESCE(o.add_on_owner, o.takeaway_add_on_owner) IS NOT NULL
      AND (o.status = 'ACCEPTED' OR (NEW.approval_state = 'DECLINED' AND o.status = 'NEW'))
      AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.tenant_id = o.tenant_id AND p.order_key = o.key)
  ) THEN RAISE(ABORT, 'TAKEAWAY_CONFLICT') END;
END;

-- Non-takeaway add-on orders advance orders.revision here (takeaway orders advance via takeaway_* triggers).
CREATE TRIGGER order_rounds_add_on_insert_version AFTER INSERT ON order_rounds
WHEN NEW.round_type = 'ADD_ON' AND NEW.source IN ('customer_liff', 'table_qr') AND EXISTS (
  SELECT 1 FROM orders o WHERE o.key = NEW.order_key AND o.tenant_id = NEW.tenant_id
    AND o.takeaway_add_on_owner IS NULL AND o.add_on_owner IS NOT NULL
) BEGIN
  UPDATE orders SET revision = revision + 1, updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
    WHERE key = NEW.order_key AND tenant_id = NEW.tenant_id;
END;

CREATE TRIGGER order_rounds_add_on_decide_version AFTER UPDATE OF approval_state ON order_rounds
WHEN NEW.decision_revision IS NOT NULL AND NEW.approval_state <> OLD.approval_state
  AND NEW.approval_state IN ('ACCEPTED', 'DECLINED') AND EXISTS (
  SELECT 1 FROM orders o WHERE o.key = NEW.order_key AND o.tenant_id = NEW.tenant_id
    AND o.takeaway_add_on_owner IS NULL AND o.add_on_owner IS NOT NULL
) BEGIN
  UPDATE orders SET revision = revision + 1, updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
    WHERE key = NEW.order_key AND tenant_id = NEW.tenant_id;
END;

CREATE TRIGGER order_rounds_status_guard BEFORE UPDATE ON orders
WHEN COALESCE(OLD.add_on_owner, OLD.takeaway_add_on_owner) IS NOT NULL BEGIN
  SELECT CASE WHEN NEW.status <> OLD.status AND NEW.status IN ('DONE', 'PICKED_UP', 'PAID')
    AND EXISTS (
      SELECT 1 FROM order_rounds r
      WHERE r.tenant_id = OLD.tenant_id AND r.order_key = OLD.key AND r.approval_state = 'PENDING'
    ) THEN RAISE(ABORT, 'TAKEAWAY_PENDING') END;
END;

CREATE TRIGGER order_rounds_status_version AFTER UPDATE OF status ON orders
WHEN OLD.add_on_owner IS NOT NULL AND OLD.takeaway_add_on_owner IS NULL AND NEW.status <> OLD.status BEGIN
  UPDATE orders SET revision = revision + 1, updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
    WHERE key = OLD.key AND tenant_id = OLD.tenant_id;
END;

CREATE TRIGGER order_rounds_status_decline AFTER UPDATE OF status ON orders
WHEN COALESCE(OLD.add_on_owner, OLD.takeaway_add_on_owner) IS NOT NULL
  AND NEW.status <> OLD.status AND NEW.status NOT IN ('NEW', 'ACCEPTED') BEGIN
  UPDATE order_rounds SET approval_state = 'DECLINED', kitchen_state = 'CANCELLED', reason = 'ORDER_CHANGED',
      decided_at = CAST(unixepoch('now') AS INTEGER) * 1000
    WHERE order_key = OLD.key AND tenant_id = OLD.tenant_id AND approval_state = 'PENDING';
END;
