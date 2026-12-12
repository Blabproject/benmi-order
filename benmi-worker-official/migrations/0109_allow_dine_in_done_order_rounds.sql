-- Allow dine-in orders in DONE status (served, not yet PAID) to accept customer add-on rounds
-- without being blocked by order_rounds triggers or auto-declined on transition to DONE.

DROP TRIGGER IF EXISTS order_rounds_submit_guard;
CREATE TRIGGER order_rounds_submit_guard BEFORE INSERT ON order_rounds
WHEN NEW.round_type = 'ADD_ON' AND NEW.source IN ('customer_liff', 'table_qr') BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM orders o WHERE o.key = NEW.order_key AND o.tenant_id = NEW.tenant_id
      AND o.revision = NEW.submitted_revision
      AND COALESCE(o.add_on_owner, o.takeaway_add_on_owner) IS NOT NULL
      AND (o.status IN ('NEW', 'ACCEPTED') OR (o.dining_option = 'dine_in' AND o.status = 'DONE'))
      AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.tenant_id = o.tenant_id AND p.order_key = o.key)
  ) THEN RAISE(ABORT, 'TAKEAWAY_CONFLICT') END;
END;

DROP TRIGGER IF EXISTS order_rounds_decision_guard;
CREATE TRIGGER order_rounds_decision_guard BEFORE UPDATE OF approval_state ON order_rounds
WHEN NEW.decision_revision IS NOT NULL AND NEW.approval_state IN ('ACCEPTED', 'DECLINED') BEGIN
  SELECT CASE WHEN OLD.approval_state <> 'PENDING' OR NOT EXISTS (
    SELECT 1 FROM orders o WHERE o.key = NEW.order_key AND o.tenant_id = NEW.tenant_id
      AND o.revision = NEW.decision_revision
      AND COALESCE(o.add_on_owner, o.takeaway_add_on_owner) IS NOT NULL
      AND (
        o.status = 'ACCEPTED'
        OR (o.dining_option = 'dine_in' AND o.status = 'DONE')
        OR (NEW.approval_state = 'DECLINED' AND o.status = 'NEW')
      )
      AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.tenant_id = o.tenant_id AND p.order_key = o.key)
  ) THEN RAISE(ABORT, 'TAKEAWAY_CONFLICT') END;
END;

DROP TRIGGER IF EXISTS order_rounds_status_decline;
CREATE TRIGGER order_rounds_status_decline AFTER UPDATE OF status ON orders
WHEN COALESCE(OLD.add_on_owner, OLD.takeaway_add_on_owner) IS NOT NULL
  AND NEW.status <> OLD.status
  AND NEW.status NOT IN ('NEW', 'ACCEPTED')
  AND NOT (OLD.dining_option = 'dine_in' AND NEW.status = 'DONE') BEGIN
  UPDATE order_rounds SET approval_state = 'DECLINED', kitchen_state = 'CANCELLED', reason = 'ORDER_CHANGED',
      decided_at = CAST(unixepoch('now') AS INTEGER) * 1000
    WHERE order_key = OLD.key AND tenant_id = OLD.tenant_id AND approval_state = 'PENDING';
END;
