ALTER TABLE `log_exercises` ADD `progress` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `logged_sets` ADD `completed_at` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `show_weaker` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `workout_exercises` ADD `progress` integer DEFAULT true NOT NULL;