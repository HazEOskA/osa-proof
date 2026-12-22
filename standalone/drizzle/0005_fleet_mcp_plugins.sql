ALTER TABLE receipts ADD COLUMN agent_name text;
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN agent_id integer;
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN agent_name text;
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN agent_name text;
--> statement-breakpoint
CREATE TABLE fleet_agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  persona TEXT NOT NULL DEFAULT '',
  connection TEXT NOT NULL DEFAULT 'builtin',
  base_url TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  api_key TEXT NOT NULL DEFAULT '',
  webhook_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'unverified',
  status_detail TEXT NOT NULL DEFAULT '',
  status_checked_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE plugins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  events TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 0,
  is_example INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'unverified',
  status_detail TEXT NOT NULL DEFAULT '',
  status_checked_at INTEGER,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE plugin_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plugin_id INTEGER NOT NULL,
  plugin_name TEXT NOT NULL,
  event TEXT NOT NULL,
  ok INTEGER NOT NULL DEFAULT 0,
  http_status INTEGER,
  detail TEXT NOT NULL DEFAULT '',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
