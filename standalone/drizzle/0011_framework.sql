CREATE TABLE IF NOT EXISTS `fw_teams` (
	`id` text PRIMARY KEY NOT NULL,
	`team_id` text NOT NULL,
	`version` text NOT NULL,
	`agents` text NOT NULL,
	`edges` text NOT NULL,
	`graph_sha256` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `fw_missions` (
	`mission_id` text PRIMARY KEY NOT NULL,
	`team_id` text NOT NULL,
	`team_version` text NOT NULL,
	`graph_sha256` text NOT NULL,
	`entry_agent_id` text NOT NULL,
	`objective` text NOT NULL,
	`input` text DEFAULT '{}' NOT NULL,
	`requirements` text NOT NULL,
	`mission_sha256` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `fw_runs` (
	`run_id` text PRIMARY KEY NOT NULL,
	`mission_id` text NOT NULL,
	`team_id` text NOT NULL,
	`team_version` text NOT NULL,
	`graph_sha256` text NOT NULL,
	`executor_mode` text DEFAULT 'fixture-local' NOT NULL,
	`verdict` text NOT NULL,
	`proof_id` text NOT NULL,
	`evidence_root` text NOT NULL,
	`final_output_sha256` text NOT NULL,
	`evidence` text NOT NULL,
	`requirement_verdicts` text NOT NULL,
	`final_output` text NOT NULL,
	`receipt` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `fw_datasets` (
	`id` text PRIMARY KEY NOT NULL,
	`dataset_id` text NOT NULL,
	`version` integer NOT NULL,
	`name` text NOT NULL,
	`examples` text NOT NULL,
	`examples_root` text NOT NULL,
	`version_sha256` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `fw_evaluators` (
	`evaluator_id` text PRIMARY KEY NOT NULL,
	`spec` text NOT NULL,
	`evaluator_sha256` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `fw_evaluations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` text NOT NULL,
	`evaluator_id` text NOT NULL,
	`proof_id` text NOT NULL,
	`receipt_sha256` text NOT NULL,
	`score` integer,
	`status` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`observation_sha256` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `fw_knowledge_docs` (
	`id` text PRIMARY KEY NOT NULL,
	`collection` text NOT NULL,
	`doc_id` text NOT NULL,
	`title` text NOT NULL,
	`text` text NOT NULL,
	`document_sha256` text NOT NULL,
	`chunks` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `fw_deployments` (
	`deployment_id` text PRIMARY KEY NOT NULL,
	`team_id` text NOT NULL,
	`team_version` text NOT NULL,
	`graph_sha256` text NOT NULL,
	`environment` text NOT NULL,
	`status` text DEFAULT 'ACTIVE' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `fw_policies` (
	`policy_id` text PRIMARY KEY NOT NULL,
	`rule` text NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `fw_queue` (
	`job_id` text PRIMARY KEY NOT NULL,
	`mission_id` text NOT NULL,
	`run_at` integer,
	`status` text DEFAULT 'queued' NOT NULL,
	`run_id` text,
	`error` text,
	`created_at` integer NOT NULL,
	`finished_at` integer
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `fw_teams_team_idx` ON `fw_teams` (`team_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `fw_runs_mission_idx` ON `fw_runs` (`mission_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `fw_datasets_dataset_idx` ON `fw_datasets` (`dataset_id`, `version`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `fw_knowledge_collection_idx` ON `fw_knowledge_docs` (`collection`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `fw_queue_status_idx` ON `fw_queue` (`status`, `run_at`);
