# ticker program file format

How to write a training program as JSON that ticker can import
(Programs → **Import files**, several at once is fine, or **Paste JSON**). One file = one program: a
schedule plus the workouts it uses.

## Shape

```jsonc
{
  "format": "ticker.program",   // required, exactly this
  "version": 2,                 // required
  "exercises": { },             // definitions for custom exercises (see below); {} if none
  "program": {
    "name": "Upper / Lower",    // required
    "description": "optional text",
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
  "notes": "optional",
  "exercises": [
    {
      "exercise": "fedb:Barbell_Bench_Press_-_Medium_Grip",  // exercise key, see below
      "notes": "optional, e.g. 'pause on chest'",
      "sets": [ { "reps": 8 }, { "reps": 8 }, { "reps": 8 } ]  // one object per set
    }
  ]
}
```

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
- `rpe` and `restSec` are accepted but not currently shown. The rest timer uses one global setting.

## Exercise keys

Each exercise is referenced by a key string:

- **Built-in: `fedb:<id>`**, from the bundled library of ~890 exercises (free-exercise-db). Look keys up in **`docs/builtin-exercises.tsv`**. It has key, name, tracked metrics, per-side default, equipment and muscles. Use the key exactly, e.g. `fedb:Barbell_Squat`, `fedb:Romanian_Deadlift`. An unknown `fedb:` key makes the whole import fail, with a list of the bad keys.
- **Custom: `custom:<name>`**, for anything not in the library. Define it once in the top-level `exercises` object under the same key:

```jsonc
"exercises": {
  "custom:Copenhagen Plank": {
    "name": "Copenhagen Plank",
    "tracksWeight": false,
    "tracksReps": false,
    "tracksTime": true,
    "tracksDistance": false,
    "perSideDefault": true,       // usually done per side
    "longDistance": false,        // true = show km/mi instead of m/yd (runs, rows)
    "category": "strength",       // optional
    "equipment": "body only",     // optional
    "primaryMuscles": ["adductors"],            // optional
    "instructions": ["Lie on your side…"]       // optional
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
      "primaryMuscles": ["adductors"]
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
          { "exercise": "fedb:Barbell_Squat", "notes": "top set then back-offs", "sets": [{ "reps": 5 }, { "reps": 8 }, { "reps": 8 }] },
          {
            "exercise": "custom:Copenhagen Plank",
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
- [ ] no weights
- [ ] schedule `workout` values are valid indexes into `workouts` (or `null`), one per position
- [ ] cycle schedules have an `anchor` date

One file per program. Importing creates a new, inactive program; the user turns
it on (several programs can be active at once, each adding its workouts to the
calendar).

Version 1 files, which had `days` and slot `day` instead of `workouts` and
`workout`, still import: each day becomes a workout.
