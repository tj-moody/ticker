ALTER TABLE `exercises` ADD `long_distance` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `distance_units` text DEFAULT 'metric' NOT NULL;--> statement-breakpoint
UPDATE `exercises` SET `long_distance` = 1 WHERE `category` = 'cardio' AND `tracks_distance` = 1;
