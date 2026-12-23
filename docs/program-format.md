# ticker program file format

How to write training programs as JSON that ticker can import
(Programs → **Import files**, several at once is fine, or **Paste JSON**).

There are two kinds of file:

- A **workout library** (`ticker.workouts`): workouts, with no schedule.
- A **program** (`ticker.program`): a schedule that says which workouts happen on which day. It refers to workouts by `id`, and they can be in the library or in the program file itself.

For several programs that share workouts (in-season, offseason…), write one
library file and one program file each. For a single program, putting its
workouts in the program file is simpler.

If you're an LLM writing one, you need this guide and
`docs/builtin-exercises.tsv` (the exercise keys). Output plain JSON: the
comments in the snippets below are explanations and would make the import fail.

## Shape

A workout library:

```jsonc
{
  "format": "ticker.workouts",  // required, exactly this
  "version": 1,                 // required
  "exercises": { },             // definitions for custom exercises (see below); {} if none
  "workouts": [ /* see below */ ]
}
```

A program:

```jsonc
{
  "format": "ticker.program",   // required, exactly this
  "version": 3,                 // required
  "exercises": { },             // custom exercises used by the workouts in this file; {} if none
  "program": {
    "name": "In-season",        // required
    "description": "optional",  // what the program is for; the first two lines show in the program list
    "workouts": [ ],            // optional: workouts defined here instead of in a library, see below
    "schedule": { /* which workouts happen when, see below */ }
  }
}
```

## Workouts

A workout looks the same in a library's `workouts` and a program's
`program.workouts`. It has an `id`, a `name` and an ordered list of exercises;
each exercise lists its sets in order.

```jsonc
{
  "id": "upper-a",      // required, see below
  "name": "Upper A",    // required
  "notes": "optional",  // about the whole workout; shown above the exercise list while doing it
  "exercises": [
    {
      "exercise": "fedb:Barbell_Bench_Press_-_Medium_Grip",  // exercise key, see below
      "notes": "Pause on the chest",  // optional cue, see below
      "progress": true,               // optional, true if left out, see below
      "sets": [ { "reps": 8 }, { "reps": 8 }, { "reps": 8 } ]  // one object per set
    }
  ]
}
```

### Workout ids

The `id` is how ticker recognizes a workout. Use a short one that won't need to
change, like `gym-a` or `upper-extras`.

- **New id:** the workout is added to the user's library.
- **Id already in the library:** that workout is updated in place. Its notes and exercises are replaced with the file's, including any changes made in the app, and every program that schedules it gets the update. It's never duplicated, and it keeps the name it has in the app: `name` is only used when the workout is first added.

So two programs that both contain `gym-a` share one workout, and the plan from
the last file imported is the one that stays. Give a variant its own id
(`gym-a-light`). Within one file, each id can be used once.

Workouts made in the app have no id until a program that schedules them is
exported. Older files' workouts have none either, so importing a library
doesn't match them, even by name.

### Notes

An exercise's `notes` show in large text during every set of it, and when
hovering over or tapping it in the plan. Write one short cue for this program ("Hips back, stop
when hamstrings stop you", "RPE 7-8, add weight when all sets feel like 7").
Effort, tempo and how to add weight go here, since they have no field of their
own. How to do the exercise belongs in a custom exercise's `instructions`;
built-ins already have them.

### Progress over time

`progress` says whether the exercise is meant to improve from session to
session. It's the "Progress over time" switch in the app.

- **`true`** (or left out): each set is compared with last time, and beating it is celebrated. Use it for anything meant to get heavier, longer, faster or more: lifts, jumps, runs, and holds being built up.
- **`false`**: the sets just count as done, with no comparison. Use it for upkeep where the same dose every time is the point: rehab and prehab, fixed isometric holds, mobility, stretching, warm-ups and cool-downs.

Decide by its purpose in this program, not by the kind of exercise: a 30 s ankle
hold done daily for upkeep is `false`, while a plank going from 30 s to 60 s is `true`.

### Set fields

Every field is optional; include only the ones the exercise tracks.

| field | meaning | example |
|---|---|---|
| `reps` | repetitions | `8` |
| `durationSec` | time in **seconds** | `20` |
| `distanceM` | distance in **meters** (always meters, even for yards/miles users) | `20`, `5000` |
| `perSide` | the reps/time are per side (unilateral) | `true` |

- **No weight.** Plans don't carry weight. It's filled in from the last session when logging, and any `weight` in the file is ignored.
- **Repeat the set object once per set.** "3×8" is three `{ "reps": 8 }` objects. They can differ, e.g. `8, 6, 4`.
- **Combine fields for compound prescriptions:**
  - "3 sets of 6×20 m sprints" is three `{ "reps": 6, "distanceM": 20 }`.
  - "20 s each side, 3 sets" is three `{ "durationSec": 20, "perSide": true }`.
  - "5 km run" is one `{ "distanceM": 5000 }`.
- **Match the exercise's tracked metrics.** The app only shows inputs for the metrics an exercise tracks (weight/reps/time/distance), so a value for a metric it doesn't track is stored but invisible. Check the `tracks` column in `builtin-exercises.tsv`.
- **Timed sets get a countdown.** `durationSec` is the target the app counts down from, and with `perSide` it runs once for each side, so give the time for one side. Leave it out to count up instead.
- **`perSide` has to be on every set it applies to.** The exercise's own per-side default isn't filled in on import.
- `rpe` and `restSec` on a set, and `supersetGroup` on an exercise, are accepted but not shown. The rest timer uses one setting for everything, so put rest or superset instructions in `notes` if they matter.

## Exercise keys

Each exercise is referenced by a key string:

- **Built-in: `fedb:<id>`**, one of the ~890 bundled exercises (free-exercise-db). Look keys up in **`docs/builtin-exercises.tsv`**. It has key, name, tracked metrics, per-side default, equipment and muscles. Use the key exactly, e.g. `fedb:Barbell_Squat`, `fedb:Romanian_Deadlift`. An unknown `fedb:` key makes the whole import fail, with a list of the bad keys.
- **Custom: `custom:<name>`**, for anything that isn't built in. Define it once in the top-level `exercises` object of the file that uses it, under the same key:

```jsonc
"exercises": {
  "custom:Copenhagen Plank": {
    "name": "Copenhagen Plank",
    "tracksWeight": false,        // the four tracks* decide which inputs show
    "tracksReps": false,
    "tracksTime": true,
    "tracksDistance": false,
    "perSideDefault": true,       // usually done per side
    "longDistance": false,        // true = show km/mi instead of m/yd (runs, rows)
    "category": "strength",       // optional
    "equipment": "body only",     // optional
    "primaryMuscles": ["adductors"],            // optional
    "instructions": ["Lie on your side…"]       // optional, one string per step
  }
}
```

If the importing user already has a custom exercise with the same `name`, that one is reused instead of creating a duplicate. Prefer a built-in when a close match exists, since built-ins come with photos and instructions.

## Schedule

Each slot is one day. `workouts` is an ordered list of workout ids, done in that
order on that day; `[]` or `null` means rest. Ids are looked up in the same
file's `program.workouts` first, then in the user's library. If any can't be
found, the whole import fails with a list of them, so import the library before
the programs, or select all the files together (libraries always go first).

List each position once: to stack workouts, put them in one slot, not in two
slots with the same position. A workout can be on a day once.

There are two kinds of schedule.

**Weekly**: positions are weekdays, 0 = Sunday … 6 = Saturday. Leave a weekday out, or give it `[]`, for rest.

```json
"schedule": {
  "kind": "weekly",
  "slots": [
    { "position": 1, "workouts": ["upper", "core"] },
    { "position": 2, "workouts": ["lower"] },
    { "position": 4, "workouts": ["upper", "core"] },
    { "position": 5, "workouts": ["lower"] }
  ]
}
```

**Cycle**: a repeating sequence of any length, not tied to the week. Positions are 0, 1, 2… in order, and `anchor` is the date (YYYY-MM-DD) that position 0 falls on. The user can change the anchor later in the app.

```json
"schedule": {
  "kind": "cycle",
  "anchor": "2026-12-21",
  "slots": [
    { "position": 0, "workouts": ["upper"] },
    { "position": 1, "workouts": ["lower"] },
    { "position": 2, "workouts": [] }
  ]
}
```

That one is upper / lower / rest, repeating every 3 days.

### Something done alongside the main plan

Extras after a gym day, or a daily ankle routine, can go in either way:

- **Stacked in the slot**, as in `["gym-a", "gym-a-extras"]`. Best when it belongs to certain days of this program: it moves, shifts and turns off with them.
- **As its own program.** Several programs can be active at once, and all of them show up on the same day. Best when it runs on its own rhythm or carries on across programs, like an ankle routine that stays on when offseason becomes in-season. For every day, use a cycle with a single slot at position 0.

Pick one of the two for each thing, or it will be on the calendar twice.

## Complete example

A library with three workouts:

```json
{
  "format": "ticker.workouts",
  "version": 1,
  "exercises": {
    "custom:Copenhagen Plank": {
      "name": "Copenhagen Plank",
      "tracksWeight": false,
      "tracksReps": false,
      "tracksTime": true,
      "tracksDistance": false,
      "perSideDefault": true,
      "primaryMuscles": ["adductors"],
      "instructions": ["Lie on your side with your top foot on a bench.", "Lift your hips and hold a straight line."]
    }
  },
  "workouts": [
    {
      "id": "gym-a",
      "name": "Gym A: Lower and Glutes",
      "notes": "Leave a rep or two in the tank on everything.",
      "exercises": [
        { "exercise": "fedb:Barbell_Squat", "notes": "Heavy set of 5, then lighter 8s", "sets": [{ "reps": 5 }, { "reps": 8 }, { "reps": 8 }] },
        { "exercise": "fedb:Romanian_Deadlift", "sets": [{ "reps": 8 }, { "reps": 8 }, { "reps": 8 }] }
      ]
    },
    {
      "id": "gym-a-extras",
      "name": "Gym A Extras",
      "exercises": [
        {
          "exercise": "custom:Copenhagen Plank",
          "notes": "Groin upkeep, stay well short of failure",
          "progress": false,
          "sets": [{ "durationSec": 20, "perSide": true }, { "durationSec": 20, "perSide": true }]
        }
      ]
    },
    {
      "id": "gym-b",
      "name": "Gym B: Upper",
      "exercises": [
        { "exercise": "fedb:Barbell_Bench_Press_-_Medium_Grip", "sets": [{ "reps": 8 }, { "reps": 8 }, { "reps": 8 }] },
        { "exercise": "fedb:Bent_Over_Barbell_Row", "sets": [{ "reps": 10 }, { "reps": 10 }, { "reps": 10 }] }
      ]
    }
  ]
}
```

A program that schedules them, with Gym A and its extras stacked on Monday. It
also defines one workout of its own, since no other program needs it:

```json
{
  "format": "ticker.program",
  "version": 3,
  "exercises": {},
  "program": {
    "name": "Offseason",
    "description": "Three days a week, building strength",
    "workouts": [
      {
        "id": "offseason-sprints",
        "name": "Offseason Sprints",
        "exercises": [
          { "exercise": "fedb:Bench_Sprint", "sets": [{ "distanceM": 20 }, { "distanceM": 20 }, { "distanceM": 20 }] }
        ]
      }
    ],
    "schedule": {
      "kind": "weekly",
      "slots": [
        { "position": 1, "workouts": ["gym-a", "gym-a-extras"] },
        { "position": 3, "workouts": ["gym-b"] },
        { "position": 5, "workouts": ["offseason-sprints"] }
      ]
    }
  }
}
```

An in-season program would be a second file with its own `name` and `schedule`,
using the same `gym-a` and `gym-b`.

## Checklist

- [ ] libraries: `"format": "ticker.workouts"`, `"version": 1`; programs: `"format": "ticker.program"`, `"version": 3`
- [ ] every workout has an `id`, used once per file, and the same id everywhere it means the same workout
- [ ] a workout shared by several programs is defined in one place, the library
- [ ] every slot has `workouts`, a list of ids (or `[]` for rest) that are all in this file or the library
- [ ] each position is listed once, with stacked workouts in the order they're done
- [ ] every `fedb:` key exists in `docs/builtin-exercises.tsv`
- [ ] every `custom:` key has a definition in the `exercises` of the file that uses it, with the four `tracks*` booleans
- [ ] set fields match what each exercise tracks; time in seconds, distance in meters
- [ ] `perSide: true` on every set done per side
- [ ] `progress: false` on rehab, mobility, warm-ups and holds that stay the same
- [ ] cues for one exercise are in its `notes`, short enough to read mid-set; anything about the whole session is in the workout's `notes`
- [ ] no weights
- [ ] cycle schedules have an `anchor` date
- [ ] plain JSON, with no comments or trailing commas

Importing a program always creates a new, inactive program, even if one with the
same name exists; the user turns it on (several can be active at once, each
adding its workouts to the calendar). An import either goes in completely or
changes nothing.

## Older files

These still import as before, with every workout added as a new one (a name
already in use gets the program name appended):

- **Version 2** programs: `workouts` without ids, and one `workout` per slot, given as an index into them.
- **Version 1** programs: `days` and slot `day` instead of `workouts` and `workout`.
