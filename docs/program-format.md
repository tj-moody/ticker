# ticker program file format

How to write a training program as JSON that ticker can import
(Programs → **Import files**, several at once is fine, or **Paste JSON**). One file = one program: a
schedule plus the workouts it uses.

If you're an LLM writing one, you need this guide and
`docs/builtin-exercises.tsv` (the exercise keys). Output plain JSON: the
comments in the snippets below are explanations and would make the import fail.

## Shape

```jsonc
{
  "format": "ticker.program",   // required, exactly this
  "version": 2,                 // required
  "exercises": { },             // definitions for custom exercises (see below); {} if none
  "program": {
    "name": "Upper / Lower",    // required
    "description": "optional",  // what the program is for; the first two lines show in the program list
    "workouts": [ /* see below */ ],
    "schedule": { /* which workout happens when, see below */ }
  }
}
```

## Workouts

`program.workouts` is a list of workouts. Each has a `name` and an ordered list
of exercises; each exercise lists its sets in order. Importing adds every one
to the user's workout library as a new workout (a name already in use gets the
program name appended), so a workout can be listed once and scheduled on many
days.

```jsonc
{
  "name": "Upper A",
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

- **Built-in: `fedb:<id>`**, from the bundled library of ~890 exercises (free-exercise-db). Look keys up in **`docs/builtin-exercises.tsv`**. It has key, name, tracked metrics, per-side default, equipment and muscles. Use the key exactly, e.g. `fedb:Barbell_Squat`, `fedb:Romanian_Deadlift`. An unknown `fedb:` key makes the whole import fail, with a list of the bad keys.
- **Custom: `custom:<name>`**, for anything not in the library. Define it once in the top-level `exercises` object under the same key:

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

Two kinds. `slots[].workout` is the **index into `program.workouts`** (0 = first workout), or `null` for rest.
One workout per position.

**Weekly**: positions are weekdays, 0 = Sunday … 6 = Saturday. Leave a weekday out, or give it `null`, for rest.

```json
"schedule": {
  "kind": "weekly",
  "slots": [
    { "position": 1, "workout": 0 },
    { "position": 2, "workout": 1 },
    { "position": 4, "workout": 0 },
    { "position": 5, "workout": 1 }
  ]
}
```

**Cycle**: a repeating sequence of any length, not tied to the week. Positions are 0, 1, 2… in order, and `anchor` is the date (YYYY-MM-DD) that position 0 falls on. The user can change the anchor later in the app.

```json
"schedule": {
  "kind": "cycle",
  "anchor": "2026-12-21",
  "slots": [
    { "position": 0, "workout": 0 },
    { "position": 1, "workout": 1 },
    { "position": 2, "workout": null }
  ]
}
```

That one is upper / lower / rest, repeating every 3 days.

**Something done alongside the main plan**, like a daily ankle routine, is best
as its own program file. Only one workout fits in a position, but several
programs can be active at once and all show up on the same day. For every day,
use a cycle with a single slot at position 0.

## Complete example

```json
{
  "format": "ticker.program",
  "version": 2,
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
  "program": {
    "name": "Upper / Lower / Rest",
    "description": "3-day cycle",
    "workouts": [
      {
        "name": "Upper",
        "exercises": [
          { "exercise": "fedb:Barbell_Bench_Press_-_Medium_Grip", "sets": [{ "reps": 8 }, { "reps": 8 }, { "reps": 8 }] },
          { "exercise": "fedb:Bent_Over_Barbell_Row", "sets": [{ "reps": 10 }, { "reps": 10 }, { "reps": 10 }] }
        ]
      },
      {
        "name": "Lower",
        "exercises": [
          { "exercise": "fedb:Barbell_Squat", "notes": "Heavy set of 5, then lighter 8s", "sets": [{ "reps": 5 }, { "reps": 8 }, { "reps": 8 }] },
          {
            "exercise": "custom:Copenhagen Plank",
            "notes": "Groin upkeep, stay well short of failure",
            "progress": false,
            "sets": [{ "durationSec": 20, "perSide": true }, { "durationSec": 20, "perSide": true }]
          },
          { "exercise": "fedb:Bench_Sprint", "sets": [{ "distanceM": 20 }, { "distanceM": 20 }, { "distanceM": 20 }] }
        ]
      }
    ],
    "schedule": {
      "kind": "cycle",
      "anchor": "2026-12-21",
      "slots": [
        { "position": 0, "workout": 0 },
        { "position": 1, "workout": 1 },
        { "position": 2, "workout": null }
      ]
    }
  }
}
```

## Checklist

- [ ] `"format": "ticker.program"`, `"version": 2`
- [ ] every `fedb:` key exists in `docs/builtin-exercises.tsv`
- [ ] every `custom:` key has a definition in `exercises` with the four `tracks*` booleans
- [ ] set fields match what each exercise tracks; time in seconds, distance in meters
- [ ] `perSide: true` on every set done per side
- [ ] `progress: false` on rehab, mobility, warm-ups and holds that stay the same
- [ ] cues for one exercise are in its `notes`, short enough to read mid-set; anything about the whole session is in the workout's `notes`
- [ ] no weights
- [ ] schedule `workout` values are valid indexes into `workouts` (or `null`), one per position
- [ ] cycle schedules have an `anchor` date
- [ ] plain JSON, with no comments or trailing commas

One file per program. Importing creates a new, inactive program; the user turns
it on (several programs can be active at once, each adding its workouts to the
calendar).

Version 1 files, which had `days` and slot `day` instead of `workouts` and
`workout`, still import: each day becomes a workout.
