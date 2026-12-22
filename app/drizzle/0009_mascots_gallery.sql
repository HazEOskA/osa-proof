CREATE TABLE `mascots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`story` text DEFAULT '' NOT NULL,
	`source` text NOT NULL,
	`blob_key` text NOT NULL,
	`prompt` text,
	`created_at` integer NOT NULL
);
