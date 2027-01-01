CREATE TABLE IF NOT EXISTS `ng_agents` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`role` text DEFAULT '' NOT NULL,
	`signal` text DEFAULT 'WAIT' NOT NULL,
	`token_budget` integer DEFAULT 0 NOT NULL,
	`cost_budget_cents` integer DEFAULT 0 NOT NULL,
	`tokens_used` integer DEFAULT 0 NOT NULL,
	`cost_used_cents` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ng_proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`agent_id` text NOT NULL,
	`title` text NOT NULL,
	`intent` text NOT NULL,
	`payload` text NOT NULL,
	`est_tokens` integer DEFAULT 0 NOT NULL,
	`est_cost_cents` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`receipt_id` integer,
	`receipt_hash` text,
	`decided_at` integer,
	`committed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ng_audit` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`event` text NOT NULL,
	`agent_id` text,
	`proposal_id` text,
	`detail` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `ng_proposals_status_idx` ON `ng_proposals` (`status`, `created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `ng_audit_created_idx` ON `ng_audit` (`created_at`);
