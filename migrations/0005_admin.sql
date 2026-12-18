ALTER TABLE `users` ADD `is_admin` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `exercise_settings` DROP COLUMN `name`;--> statement-breakpoint
ALTER TABLE `exercise_settings` DROP COLUMN `tracks_weight`;--> statement-breakpoint
ALTER TABLE `exercise_settings` DROP COLUMN `tracks_reps`;--> statement-breakpoint
ALTER TABLE `exercise_settings` DROP COLUMN `tracks_time`;--> statement-breakpoint
ALTER TABLE `exercise_settings` DROP COLUMN `tracks_distance`;--> statement-breakpoint
ALTER TABLE `exercise_settings` DROP COLUMN `per_side_default`;--> statement-breakpoint
ALTER TABLE `exercise_settings` DROP COLUMN `long_distance`;--> statement-breakpoint
UPDATE `users` SET `is_admin` = 1 WHERE `id` = 1;
