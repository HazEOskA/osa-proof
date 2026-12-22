DROP TABLE entry_details;
--> statement-breakpoint
DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  intent TEXT NOT NULL,
  payload TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  receipt_hash TEXT NOT NULL,
  signature TEXT NOT NULL,
  merkle_root TEXT NOT NULL,
  anchor_status TEXT NOT NULL DEFAULT 'none',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE verifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_id INTEGER,
  receipt_hash TEXT NOT NULL,
  result TEXT NOT NULL,
  checks TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
