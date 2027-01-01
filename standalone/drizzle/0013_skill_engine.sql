CREATE TABLE IF NOT EXISTS `skills` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`version` text DEFAULT '1.0.0' NOT NULL,
	`status` text DEFAULT 'BRAK' NOT NULL,
	`active` integer DEFAULT 0 NOT NULL,
	`executor` text,
	`manifest_json` text NOT NULL,
	`integrity_hash` text NOT NULL,
	`granted_permissions` text DEFAULT '[]' NOT NULL,
	`requested_permissions` text DEFAULT '[]' NOT NULL,
	`last_test` text,
	`run_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `skill_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`skill_id` text NOT NULL,
	`version` text NOT NULL,
	`manifest_json` text NOT NULL,
	`integrity_hash` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `skill_executions` (
	`id` text PRIMARY KEY NOT NULL,
	`skill_id` text NOT NULL,
	`project_id` text NOT NULL,
	`executor_id` text NOT NULL,
	`verifier_id` text NOT NULL,
	`status` text DEFAULT 'failed' NOT NULL,
	`input_json` text NOT NULL,
	`output_json` text,
	`artifact_hash` text,
	`receipt_id` integer,
	`receipt_hash` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`cost_cents` integer DEFAULT 0 NOT NULL,
	`error` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `skill_artifacts` (
	`id` text PRIMARY KEY NOT NULL,
	`execution_id` text NOT NULL,
	`project_id` text NOT NULL,
	`kind` text DEFAULT 'result' NOT NULL,
	`hash` text NOT NULL,
	`content_json` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `skills_code_idx` ON `skills` (`code`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `skill_versions_skill_idx` ON `skill_versions` (`skill_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `skill_executions_project_idx` ON `skill_executions` (`project_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `skill_artifacts_project_idx` ON `skill_artifacts` (`project_id`, `created_at`);
