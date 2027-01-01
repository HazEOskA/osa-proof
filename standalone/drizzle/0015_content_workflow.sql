CREATE TABLE IF NOT EXISTS `content_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`idea_id` integer,
	`title` text NOT NULL,
	`stage` text DEFAULT 'brief' NOT NULL,
	`hook` text DEFAULT '' NOT NULL,
	`caption` text DEFAULT '' NOT NULL,
	`checklist_json` text DEFAULT '[]' NOT NULL,
	`source_ref` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `content_items_stage_idx` ON `content_items` (`stage`, `created_at`);
