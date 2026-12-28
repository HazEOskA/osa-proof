CREATE TABLE `tavern_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`agent_id` text NOT NULL,
	`project_id` text NOT NULL,
	`mission_id` text,
	`workspace_id` text,
	`conversation_id` text,
	`agent_name` text DEFAULT '' NOT NULL,
	`host` text,
	`activity` text DEFAULT 'UNKNOWN' NOT NULL,
	`lifecycle` text DEFAULT 'active' NOT NULL,
	`stop_state` text DEFAULT 'none' NOT NULL,
	`executor_kind` text DEFAULT 'unknown' NOT NULL,
	`executor_workspace_id` text,
	`executor_process_id` text,
	`executor_endpoint_ref` text,
	`supports_cancel` integer DEFAULT 0 NOT NULL,
	`capabilities` text DEFAULT '[]' NOT NULL,
	`lease_holder_id` text,
	`lease_holder_kind` text,
	`lease_acquired_at` integer,
	`lease_expires_at` integer,
	`fencing_token` integer DEFAULT 0 NOT NULL,
	`evidence_refs` text DEFAULT '[]' NOT NULL,
	`detail` text,
	`last_seen_at` integer,
	`stopped_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `tavern_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` text NOT NULL,
	`project_id` text NOT NULL,
	`type` text NOT NULL,
	`payload` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `tavern_sessions_project_idx` ON `tavern_sessions` (`project_id`);
--> statement-breakpoint
CREATE INDEX `tavern_events_project_id_idx` ON `tavern_events` (`project_id`, `id`);
