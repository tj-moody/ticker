# ticker

Workout tracker. React + Vite frontend and a Hono API, deployed together as a single Cloudflare Worker with D1.

## Setup

Tooling is the `cf` CLI. All commands are tasks in `projfile.lua`.

```sh
npm install
npm run db:migrate:local          # local D1 in .cloudflare/state
cf dev                      # http://localhost:5173
npm run db:seed:local             # with dev running: load ~890 exercises
```

## Commands

```sh
cf dev                      # vite + worker, one server
npm run build               # typecheck + build (.cloudflare/output)
npm run typecheck
npm run db:generate         # edit src/worker/db/schema.ts, then generate a migration
npm run db:migrate:local          # apply locally            (db:migrate:remote for the deployed db)
npm run db:seed:local             # seed locally             (db:seed:remote for the deployed db)
npm run deploy              # build + cf deploy --prebuilt
```

## Layout

```
cloudflare.config.ts   worker config (D1 binding, assets/SPA routing)
src/worker/            Hono API (/api/*); db/schema.ts is the Drizzle schema
src/shared/            code used by both sides (schedule resolution)
src/web/               React app (TanStack Query, react-router, plain CSS)
scripts/               seed script
migrations/            drizzle-kit output, applied by `cf d1 migrations`
```

## Model notes

- **Exercises** track any mix of weight / reps / time / distance (`tracks_*` flags), plus `per_side_default`. Built-ins have `user_id = NULL`; only an admin can edit them.
- **Workouts** (`workouts → workout_exercises → planned_sets`) are the user's library of reusable plans ("Upper A"). A workout isn't owned by a program: several programs can schedule the same one, and editing it changes it everywhere. Copy it to make a variant.
- **Programs** are schedules of workouts (`schedule_slots`, a row per workout; several at one position are stacked on that day in `sort` order). Any number can be active (`programs.active`); the calendar shows all of them. Copying a program copies the schedule, not the workouts.
  - `weekly`: slot position is the weekday (0 = Sun).
  - `cycle`: an N-slot list repeating forever from `schedule_anchor`, e.g. upper / lower / rest.
  - `schedule_overrides` (one-off change on a date, replacing that day's whole stack) and `schedule_pauses` (push a cycle back) belong to one program, so changing one program's day leaves the others alone.
  - Resolution happens in `src/shared/schedule.ts`.
- **Logs** (`logs → log_exercises → logged_sets`) record one time a workout was done (`workout_id`, plus `program_id` when it fulfilled a schedule). Sets are copied from the plan when a log starts and never point back at it, so editing a workout doesn't change history.
- **Weights** are stored in kg.

## Program files

Use Export / Copy JSON on a program, and Import files (pick several at once) / Paste JSON (one file, or a JSON array of them) on the Programs page. Two formats, both in `src/worker/routes/transfer.ts`, with a guide in `docs/program-format.md`:
- `ticker.workouts` v1 is a library of workouts, each with a stable `id` (`workouts.key`). Importing an id that's already there updates that workout in place.
- `ticker.program` v3 is a schedule. Each slot lists workout ids in order, found in the file's own `workouts` or else in the library. Exports use this, with the workouts included; a workout made in the app gets its id on first export.
- Built-in exercises are referenced as `fedb:<free-exercise-db id>`.
- Custom exercises are embedded in full under `exercises`. On import, they're matched by name to your existing custom exercises, or created if there's no match.
- v2 files (slots point at `workouts` by index) and v1 files (with `days`) still import; each of their workouts becomes a new one.
- Empty fields are left out of sets.

## Deploying (first time)

```sh
cf auth login
cf d1 create --name ticker         # paste the id into D1_ID in cloudflare.config.ts
npm run db:migrate:remote
npm run db:seed:remote
npm run deploy
```

After that, run `npm run db:migrate:remote && npm run deploy` for each release.

## Toolchain notes

- The D1 id is defined once, in `cloudflare.config.ts`. The scripts read it from there, because `cf d1` commands take an id, not a name.
- `cf d1 query` has no `--local` mode, so the local seed goes through the dev-only `POST /api/admin/sql` endpoint, which refuses non-localhost hosts. The remote seed uses `cf d1 query --batch`.
- Deploys use `vite build` followed by `cf deploy --prebuilt`. A plain `cf deploy` fails: it looks for a `cf-vite` delegate binary that `@cloudflare/vite-plugin` 2.x doesn't ship yet.

## Auth (Cloudflare Access)

Sign-in is handled by Cloudflare Access (Google as the login method) in front of
the deployed Worker. Every request Access lets through carries a signed JWT
(`Cf-Access-Jwt-Assertion`); `src/worker/auth.ts` verifies it against the team's
keys and audience tag, then maps the email to a `users` row (created on first
sign-in). The first sign-in ever claims user 1, the pre-auth data and admin.

- Configure `ACCESS_TEAM` and `ACCESS_AUD` in `cloudflare.config.ts`. With either
  empty, the deployed API refuses every request.
- `cf dev` skips Access and acts as user 1 (`AUTH_DEV_USER`, set only in
  development mode).

## Full backup

Settings → Backup downloads one JSON file (`"format": "ticker.backup"`) with
everything in the account: settings, custom exercises, hidden exercises, the
workout library, every program (schedule, pushes, calendar changes) and all
logs. Version 1 backups (from before workouts were separate from programs)
still restore.
Built-in exercises are referenced as `fedb:<id>`, so a backup restores into
any database that has been seeded.

Restoring replaces all of the account's data with the file's, in a single D1
batch (all or nothing). The app downloads a backup of the current data first.
API: `GET /api/backup/export`, `POST /api/backup/import` (`src/worker/routes/backup.ts`).
