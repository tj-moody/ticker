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

- **Exercises** track any mix of weight / reps / time / distance (`tracks_*` flags), plus `per_side_default`. Built-ins have `user_id = NULL` and are read-only. Editing one creates a personal copy (`POST /exercises/:id/fork`).
- **Programs → days → day_exercises → planned_sets** hold the plan. Copying a program deep-copies all of it. The current plan is `users.active_program_id`.
- **Scheduling** (`schedule_slots`):
  - `weekly`: slot position is the weekday (0 = Sun).
  - `cycle`: an N-slot list repeating forever from `schedule_anchor`, e.g. upper / lower / rest.
  - `schedule_overrides` holds one-off changes to a single date.
  - Resolution happens in `src/shared/schedule.ts`.
- **Logs** (`workouts → workout_exercises → logged_sets`) are copied from the plan when a workout starts and never point back at it, so editing a plan doesn't change history.
- **Weights** are stored in kg.
- **Auth**: there's none yet. The middleware in `src/worker/index.ts` hardcodes `userId = 1`, and every table is scoped by user.

## Program files

Use Export / Copy JSON on a program, and Import file / Paste JSON on the Programs page. The file is `ticker.program` v1 (`src/worker/routes/transfer.ts`):
- Built-in exercises are referenced as `fedb:<free-exercise-db id>`.
- Custom exercises are embedded in full under `exercises`. On import, they're matched by name to your existing custom exercises, or created if there's no match.
- Schedule slots reference days by their index in `days`.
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
everything in the account: settings, custom exercises, hidden exercises, every
program (days, plans, schedule, pushes), calendar changes and all workouts.
Built-in exercises are referenced as `fedb:<id>`, so a backup restores into
any database that has been seeded.

Restoring replaces all of the account's data with the file's, in a single D1
batch (all or nothing). The app downloads a backup of the current data first.
API: `GET /api/backup/export`, `POST /api/backup/import` (`src/worker/routes/backup.ts`).
