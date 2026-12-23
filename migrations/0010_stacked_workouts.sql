DROP INDEX `schedule_overrides_program_date_idx`;--> statement-breakpoint
ALTER TABLE `schedule_overrides` ADD `sort` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `schedule_overrides_program_date_sort_idx` ON `schedule_overrides` (`program_id`,`date`,`sort`);--> statement-breakpoint
ALTER TABLE `schedule_slots` ADD `sort` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `workouts` ADD `key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `workouts_user_key_idx` ON `workouts` (`user_id`,`key`);