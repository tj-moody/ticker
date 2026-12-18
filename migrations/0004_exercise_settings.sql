CREATE TABLE `exercise_settings` (
	`user_id` integer NOT NULL,
	`exercise_id` integer NOT NULL,
	`hidden` integer DEFAULT false NOT NULL,
	`name` text,
	`tracks_weight` integer,
	`tracks_reps` integer,
	`tracks_time` integer,
	`tracks_distance` integer,
	`per_side_default` integer,
	`long_distance` integer,
	PRIMARY KEY(`user_id`, `exercise_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`exercise_id`) REFERENCES `exercises`(`id`) ON UPDATE no action ON DELETE cascade
);
