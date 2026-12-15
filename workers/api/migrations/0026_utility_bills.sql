-- Utility bills (issue #100): one property-scoped bill split across individual tenants.
-- Each included tenant's share is an ordinary `payments` row (charge_type 'utility',
-- utility_bill_id set), so cash/online claims, proof upload, verification and overdue
-- marking all come from the existing payments flow.

CREATE TABLE IF NOT EXISTS utility_bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  total_cents INTEGER NOT NULL DEFAULT 0,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  due_date TEXT NOT NULL,
  -- JSON array of room ids; empty array = whole property.
  room_ids TEXT NOT NULL DEFAULT '[]',
  allocation_method TEXT NOT NULL DEFAULT 'equal',
  -- 'app': tenants pay through the app; 'manual': landlord collects in person.
  collection_mode TEXT NOT NULL DEFAULT 'app',
  image_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  cancel_reason TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  published_at TEXT,
  cancelled_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_utility_bills_property
  ON utility_bills(property_id, status, due_date);

-- The tenant snapshot: every tenant considered for the bill, included or not.
CREATE TABLE IF NOT EXISTS utility_bill_tenants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_id INTEGER NOT NULL REFERENCES utility_bills(id) ON DELETE CASCADE,
  boarder_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id INTEGER NOT NULL,
  room_id INTEGER NOT NULL,
  included INTEGER NOT NULL DEFAULT 1,
  exclusion_reason TEXT,
  amount_cents INTEGER NOT NULL DEFAULT 0,
  -- Manual-collection bills: the landlord already took this tenant's cash at publish.
  collected INTEGER NOT NULL DEFAULT 0,
  -- Money already handed back to a paid tenant after a correction lowered their share;
  -- refund still owed = paid - refunded - amount (derived, never stored).
  refunded_cents INTEGER NOT NULL DEFAULT 0,
  UNIQUE (bill_id, boarder_id)
);

CREATE INDEX IF NOT EXISTS idx_utility_bill_tenants_boarder
  ON utility_bill_tenants(boarder_id, bill_id);

CREATE TABLE IF NOT EXISTS utility_bill_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_id INTEGER NOT NULL REFERENCES utility_bills(id) ON DELETE CASCADE,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_utility_bill_events_bill
  ON utility_bill_events(bill_id, created_at);

ALTER TABLE payments ADD COLUMN utility_bill_id INTEGER REFERENCES utility_bills(id);

CREATE INDEX IF NOT EXISTS idx_payments_utility_bill
  ON payments(utility_bill_id, boarder_id);
