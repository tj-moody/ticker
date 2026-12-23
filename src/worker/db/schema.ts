import { sql } from 'drizzle-orm'
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

const id = () => integer('id').primaryKey({ autoIncrement: true })
const createdAt = () =>
  integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`)

// ── users ────────────────────────────────────────────────────────────────

export const users = sqliteTable('users', {
  id: id(),
  name: text('name').notNull(),
  email: text('email').unique(),
  units: text('units', { enum: ['kg', 'lb'] }).notNull().default('kg'),
  // weights/distances are always stored in kg / meters; these only pick display units
  distanceUnits: text('distance_units', { enum: ['metric', 'imperial'] }).notNull().default('metric'),
  // can edit the shared built-in exercises
  isAdmin: integer('is_admin', { mode: 'boolean' }).notNull().default(false),
  // rest timer target after each set, in seconds; 0 = no rest timer
  restSec: integer('rest_sec').notNull().default(90),
  // point out sets that were weaker than last time (off: only the better ones)
  showWeaker: integer('show_weaker', { mode: 'boolean' }).notNull().default(false),
  createdAt: createdAt(),
})

// ── exercises ────────────────────────────────────────────────────────────
// Which metrics an exercise tracks is a set of flags rather than an enum, so
// any combination works: weight+reps (squat), time (plank), reps+distance
// (6x20m sprints), reps+time, distance, etc.

export const exercises = sqliteTable(
  'exercises',
  {
    id: id(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }), // null = built-in
    sourceId: text('source_id'), // id in the seed dataset, for idempotent re-seeding
    name: text('name').notNull(),
    category: text('category'), // strength, stretching, plyometrics, cardio...
    equipment: text('equipment'),
    mechanic: text('mechanic'), // compound / isolation
    primaryMuscles: text('primary_muscles', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
    secondaryMuscles: text('secondary_muscles', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
    instructions: text('instructions', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
    images: text('images', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
    tracksWeight: integer('tracks_weight', { mode: 'boolean' }).notNull().default(false),
    tracksReps: integer('tracks_reps', { mode: 'boolean' }).notNull().default(false),
    tracksTime: integer('tracks_time', { mode: 'boolean' }).notNull().default(false),
    tracksDistance: integer('tracks_distance', { mode: 'boolean' }).notNull().default(false),
    perSideDefault: integer('per_side_default', { mode: 'boolean' }).notNull().default(false),
    // distance shown in km/mi (runs) instead of m/yd (sprints, carries)
    longDistance: integer('long_distance', { mode: 'boolean' }).notNull().default(false),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index('exercises_user_idx').on(t.userId),
    uniqueIndex('exercises_source_idx').on(t.sourceId),
  ],
)

// Per-user view settings for an exercise. Only hiding for now: what an
// exercise tracks belongs to its owner (or an admin, for built-ins).
export const exerciseSettings = sqliteTable(
  'exercise_settings',
  {
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    exerciseId: integer('exercise_id').notNull().references(() => exercises.id, { onDelete: 'cascade' }),
    hidden: integer('hidden', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.userId, t.exerciseId] })],
)

// ── workouts (templates) ─────────────────────────────────────────────────
// A workout is a reusable plan ("Upper A"): exercises with planned sets. It
// belongs to the user, not to a program, so one workout can be scheduled by
// several programs and editing it changes it everywhere.

export const workouts = sqliteTable(
  'workouts',
  {
    id: id(),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    // stable id from an imported file ("gym-a"): importing it again updates this workout.
    // null for workouts made in the app, until one is exported
    key: text('key'),
    name: text('name').notNull(),
    notes: text('notes'),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('workouts_user_idx').on(t.userId), uniqueIndex('workouts_user_key_idx').on(t.userId, t.key)],
)

export const workoutExercises = sqliteTable(
  'workout_exercises',
  {
    id: id(),
    workoutId: integer('workout_id').notNull().references(() => workouts.id, { onDelete: 'cascade' }),
    exerciseId: integer('exercise_id').notNull().references(() => exercises.id),
    position: integer('position').notNull(),
    supersetGroup: integer('superset_group'),
    notes: text('notes'),
    // meant to improve over time; off for upkeep (holds, rehab), which is never compared with last time
    progress: integer('progress', { mode: 'boolean' }).notNull().default(true),
  },
  (t) => [index('workout_exercises_workout_idx').on(t.workoutId)],
)

// Shared target/actual fields between planned and logged sets
const setFields = () => ({
  position: integer('position').notNull(),
  reps: integer('reps'),
  weight: real('weight'), // in kg; convert on display
  durationSec: integer('duration_sec'),
  distanceM: real('distance_m'),
  perSide: integer('per_side', { mode: 'boolean' }).notNull().default(false),
  rpe: real('rpe'),
})

export const plannedSets = sqliteTable(
  'planned_sets',
  {
    id: id(),
    workoutExerciseId: integer('workout_exercise_id').notNull().references(() => workoutExercises.id, { onDelete: 'cascade' }),
    ...setFields(),
    restSec: integer('rest_sec'),
  },
  (t) => [index('planned_sets_we_idx').on(t.workoutExerciseId)],
)

// ── programs (schedules of workouts) ─────────────────────────────────────

export const programs = sqliteTable(
  'programs',
  {
    id: id(),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    copiedFromId: integer('copied_from_id'),
    // Scheduling:
    //  weekly: slots are keyed by weekday (0=Sun..6=Sat)
    //  cycle:  slots are an ordered list of length N repeating forever from scheduleAnchor
    //          (e.g. upper / lower / rest -> 3-day cycle)
    scheduleKind: text('schedule_kind', { enum: ['weekly', 'cycle'] }).notNull().default('weekly'),
    scheduleAnchor: text('schedule_anchor'), // YYYY-MM-DD, the date of cycle slot 0
    // any number of programs can be active; their schedules all show up
    active: integer('active', { mode: 'boolean' }).notNull().default(false),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('programs_user_idx').on(t.userId)],
)

// What a program has at each position of its schedule: a row per workout, done
// in `sort` order, or one row with no workout for rest.
export const scheduleSlots = sqliteTable(
  'schedule_slots',
  {
    id: id(),
    programId: integer('program_id').notNull().references(() => programs.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(), // weekday for weekly, cycle index for cycle
    sort: integer('sort').notNull().default(0), // order within the day
    workoutId: integer('workout_id').references(() => workouts.id), // null = rest
  },
  (t) => [index('schedule_slots_program_idx').on(t.programId)],
)

// Rest days inserted into a repeating cycle ("push back"): `days` rest days
// start at `date` and everything after shifts later. Earlier dates are untouched.
export const schedulePauses = sqliteTable(
  'schedule_pauses',
  {
    id: id(),
    programId: integer('program_id').notNull().references(() => programs.id, { onDelete: 'cascade' }),
    date: text('date').notNull(), // YYYY-MM-DD
    days: integer('days').notNull().default(1),
  },
  (t) => [uniqueIndex('schedule_pauses_program_date_idx').on(t.programId, t.date)],
)

// One-off change to one program's schedule on one date (change / move / skip).
// The date's rows replace everything the program had that day: a row per
// workout in `sort` order, or one row with no workout for rest.
export const scheduleOverrides = sqliteTable(
  'schedule_overrides',
  {
    id: id(),
    programId: integer('program_id').notNull().references(() => programs.id, { onDelete: 'cascade' }),
    date: text('date').notNull(), // YYYY-MM-DD
    sort: integer('sort').notNull().default(0), // order within the day
    workoutId: integer('workout_id').references(() => workouts.id), // null = rest/skip
  },
  (t) => [uniqueIndex('schedule_overrides_program_date_sort_idx').on(t.programId, t.date, t.sort)],
)

// ── logs (what was actually done) ────────────────────────────────────────
// Logs copy planned sets in when started and never point back at them, so
// editing a workout never rewrites history.

export const logs = sqliteTable(
  'logs',
  {
    id: id(),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    workoutId: integer('workout_id').references(() => workouts.id, { onDelete: 'set null' }), // null = freestyle
    programId: integer('program_id').references(() => programs.id, { onDelete: 'set null' }), // schedule it fulfilled
    // set only for an activity that isn't tracked by sets ("Pickup basketball"): no workout, no exercises
    name: text('name'),
    date: text('date').notNull(), // YYYY-MM-DD, local date the log counts for
    startedAt: integer('started_at', { mode: 'timestamp' }),
    finishedAt: integer('finished_at', { mode: 'timestamp' }),
    notes: text('notes'),
  },
  (t) => [index('logs_user_date_idx').on(t.userId, t.date)],
)

export const logExercises = sqliteTable(
  'log_exercises',
  {
    id: id(),
    logId: integer('log_id').notNull().references(() => logs.id, { onDelete: 'cascade' }),
    exerciseId: integer('exercise_id').notNull().references(() => exercises.id),
    position: integer('position').notNull(),
    notes: text('notes'),
    progress: integer('progress', { mode: 'boolean' }).notNull().default(true), // copied from the plan
  },
  (t) => [
    index('log_exercises_log_idx').on(t.logId),
    index('log_exercises_exercise_idx').on(t.exerciseId), // progress queries
  ],
)

export const loggedSets = sqliteTable(
  'logged_sets',
  {
    id: id(),
    logExerciseId: integer('log_exercise_id').notNull().references(() => logExercises.id, { onDelete: 'cascade' }),
    ...setFields(),
    completed: integer('completed', { mode: 'boolean' }).notNull().default(false),
    completedAt: integer('completed_at', { mode: 'timestamp' }), // null if checked off after the log was finished
  },
  (t) => [index('logged_sets_le_idx').on(t.logExerciseId)],
)
