-- Restructure: workouts become standalone templates scheduled by programs;
-- several programs can be active; logged sessions become "logs".
--   program_days    -> workouts (same ids; user from the program)
--   day_exercises   -> workout_exercises (same ids)
--   planned_sets    -> planned_sets (day_exercise_id -> workout_exercise_id)
--   schedule_slots  -> program_day_id -> workout_id
--   schedule_overrides: per user -> per program (rest overrides go to the active program)
--   workouts (logged) -> logs (+ program_id from the day's program)
--   workout_exercises (logged) -> log_exercises; logged_sets re-pointed
--   users.active_program_id -> programs.active
-- Old tables are renamed aside first, so dropping them can't cascade into new ones.
PRAGMA defer_foreign_keys = on;
--> statement-breakpoint
ALTER TABLE `logged_sets` RENAME TO `_old_logged_sets`;
--> statement-breakpoint
ALTER TABLE `workout_exercises` RENAME TO `_old_workout_exercises`;
--> statement-breakpoint
ALTER TABLE `workouts` RENAME TO `_old_workouts`;
--> statement-breakpoint
ALTER TABLE `planned_sets` RENAME TO `_old_planned_sets`;
--> statement-breakpoint
ALTER TABLE `day_exercises` RENAME TO `_old_day_exercises`;
--> statement-breakpoint
ALTER TABLE `schedule_overrides` RENAME TO `_old_schedule_overrides`;
--> statement-breakpoint
ALTER TABLE `schedule_slots` RENAME TO `_old_schedule_slots`;
--> statement-breakpoint
ALTER TABLE `program_days` RENAME TO `_old_program_days`;
--> statement-breakpoint
ALTER TABLE `programs` ADD `active` integer DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE `programs` SET `active` = 1 WHERE `id` IN (SELECT `active_program_id` FROM `users` WHERE `active_program_id` IS NOT NULL);
--> statement-breakpoint
CREATE TABLE `workouts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`notes` text,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `workout_exercises` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workout_id` integer NOT NULL,
	`exercise_id` integer NOT NULL,
	`position` integer NOT NULL,
	`superset_group` integer,
	`notes` text,
	FOREIGN KEY (`workout_id`) REFERENCES `workouts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`exercise_id`) REFERENCES `exercises`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `planned_sets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`workout_exercise_id` integer NOT NULL,
	`position` integer NOT NULL,
	`reps` integer,
	`weight` real,
	`duration_sec` integer,
	`distance_m` real,
	`per_side` integer DEFAULT false NOT NULL,
	`rpe` real,
	`rest_sec` integer,
	FOREIGN KEY (`workout_exercise_id`) REFERENCES `workout_exercises`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `schedule_slots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`program_id` integer NOT NULL,
	`position` integer NOT NULL,
	`workout_id` integer,
	FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workout_id`) REFERENCES `workouts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `schedule_overrides` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`program_id` integer NOT NULL,
	`date` text NOT NULL,
	`workout_id` integer,
	FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workout_id`) REFERENCES `workouts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`workout_id` integer,
	`program_id` integer,
	`date` text NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	`notes` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workout_id`) REFERENCES `workouts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `log_exercises` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`log_id` integer NOT NULL,
	`exercise_id` integer NOT NULL,
	`position` integer NOT NULL,
	`notes` text,
	FOREIGN KEY (`log_id`) REFERENCES `logs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`exercise_id`) REFERENCES `exercises`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `logged_sets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`log_exercise_id` integer NOT NULL,
	`position` integer NOT NULL,
	`reps` integer,
	`weight` real,
	`duration_sec` integer,
	`distance_m` real,
	`per_side` integer DEFAULT false NOT NULL,
	`rpe` real,
	`completed` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`log_exercise_id`) REFERENCES `log_exercises`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- workout templates: one per old program day. Names that now clash in a
-- user's library get their program's name appended.
INSERT INTO `workouts` (`id`, `user_id`, `name`, `notes`, `archived`, `created_at`)
SELECT d.`id`, p.`user_id`,
  CASE WHEN (SELECT count(*) FROM `_old_program_days` d2 JOIN `programs` p2 ON p2.`id` = d2.`program_id`
             WHERE p2.`user_id` = p.`user_id` AND p2.`archived` = 0 AND d2.`name` = d.`name`) > 1
       THEN d.`name` || ' (' || p.`name` || ')' ELSE d.`name` END,
  d.`notes`, p.`archived`, p.`created_at`
FROM `_old_program_days` d JOIN `programs` p ON p.`id` = d.`program_id`;
--> statement-breakpoint
INSERT INTO `workout_exercises` (`id`, `workout_id`, `exercise_id`, `position`, `superset_group`, `notes`)
SELECT `id`, `program_day_id`, `exercise_id`, `position`, `superset_group`, `notes` FROM `_old_day_exercises`;
--> statement-breakpoint
INSERT INTO `planned_sets` (`id`, `workout_exercise_id`, `position`, `reps`, `weight`, `duration_sec`, `distance_m`, `per_side`, `rpe`, `rest_sec`)
SELECT `id`, `day_exercise_id`, `position`, `reps`, `weight`, `duration_sec`, `distance_m`, `per_side`, `rpe`, `rest_sec` FROM `_old_planned_sets`;
--> statement-breakpoint
INSERT INTO `schedule_slots` (`id`, `program_id`, `position`, `workout_id`)
SELECT `id`, `program_id`, `position`, `program_day_id` FROM `_old_schedule_slots`;
--> statement-breakpoint
-- overrides now belong to a program: the overriding day's program, or for a
-- rest override, the user's active program (dropped if they had none)
INSERT INTO `schedule_overrides` (`id`, `program_id`, `date`, `workout_id`)
SELECT o.`id`,
  COALESCE((SELECT d.`program_id` FROM `_old_program_days` d WHERE d.`id` = o.`program_day_id`),
           (SELECT u.`active_program_id` FROM `users` u WHERE u.`id` = o.`user_id`)),
  o.`date`, o.`program_day_id`
FROM `_old_schedule_overrides` o
WHERE COALESCE((SELECT d.`program_id` FROM `_old_program_days` d WHERE d.`id` = o.`program_day_id`),
               (SELECT u.`active_program_id` FROM `users` u WHERE u.`id` = o.`user_id`)) IS NOT NULL;
--> statement-breakpoint
INSERT INTO `logs` (`id`, `user_id`, `workout_id`, `program_id`, `date`, `started_at`, `finished_at`, `notes`)
SELECT w.`id`, w.`user_id`, w.`program_day_id`,
  (SELECT d.`program_id` FROM `_old_program_days` d WHERE d.`id` = w.`program_day_id`),
  w.`date`, w.`started_at`, w.`finished_at`, w.`notes`
FROM `_old_workouts` w;
--> statement-breakpoint
INSERT INTO `log_exercises` (`id`, `log_id`, `exercise_id`, `position`, `notes`)
SELECT `id`, `workout_id`, `exercise_id`, `position`, `notes` FROM `_old_workout_exercises`;
--> statement-breakpoint
INSERT INTO `logged_sets` (`id`, `log_exercise_id`, `position`, `reps`, `weight`, `duration_sec`, `distance_m`, `per_side`, `rpe`, `completed`)
SELECT `id`, `workout_exercise_id`, `position`, `reps`, `weight`, `duration_sec`, `distance_m`, `per_side`, `rpe`, `completed` FROM `_old_logged_sets`;
--> statement-breakpoint
DROP TABLE `_old_logged_sets`;
--> statement-breakpoint
DROP TABLE `_old_workout_exercises`;
--> statement-breakpoint
DROP TABLE `_old_workouts`;
--> statement-breakpoint
DROP TABLE `_old_planned_sets`;
--> statement-breakpoint
DROP TABLE `_old_day_exercises`;
--> statement-breakpoint
DROP TABLE `_old_schedule_overrides`;
--> statement-breakpoint
DROP TABLE `_old_schedule_slots`;
--> statement-breakpoint
DROP TABLE `_old_program_days`;
--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `active_program_id`;
--> statement-breakpoint
CREATE INDEX `workouts_user_idx` ON `workouts` (`user_id`);
--> statement-breakpoint
CREATE INDEX `workout_exercises_workout_idx` ON `workout_exercises` (`workout_id`);
--> statement-breakpoint
CREATE INDEX `planned_sets_we_idx` ON `planned_sets` (`workout_exercise_id`);
--> statement-breakpoint
CREATE INDEX `schedule_slots_program_idx` ON `schedule_slots` (`program_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `schedule_overrides_program_date_idx` ON `schedule_overrides` (`program_id`,`date`);
--> statement-breakpoint
CREATE INDEX `logs_user_date_idx` ON `logs` (`user_id`,`date`);
--> statement-breakpoint
CREATE INDEX `log_exercises_log_idx` ON `log_exercises` (`log_id`);
--> statement-breakpoint
CREATE INDEX `log_exercises_exercise_idx` ON `log_exercises` (`exercise_id`);
--> statement-breakpoint
CREATE INDEX `logged_sets_le_idx` ON `logged_sets` (`log_exercise_id`);
