import { and, asc, desc, eq, getTableColumns, gte, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import {
  dayExercises,
  exercises,
  loggedSets,
  plannedSets,
  programDays,
  programs,
  workoutExercises,
  workouts,
} from '../db/schema'
import { applySetting, settingsFor } from '../exerciseSettings'
import { intParam, type AppEnv, type Ctx } from '../env'

const app = new Hono<AppEnv>()

async function ownWorkout(c: Ctx, id: number) {
  const [w] = await c
    .get('db')
    .select()
    .from(workouts)
    .where(and(eq(workouts.id, id), eq(workouts.userId, c.get('userId'))))
  if (!w) throw new HTTPException(404, { message: 'workout not found' })
  return w
}

async function ownWorkoutExercise(c: Ctx, id: number) {
  const [row] = await c
    .get('db')
    .select({ we: workoutExercises })
    .from(workoutExercises)
    .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
    .where(and(eq(workoutExercises.id, id), eq(workouts.userId, c.get('userId'))))
  if (!row) throw new HTTPException(404, { message: 'workout exercise not found' })
  return row.we
}

async function ownSet(c: Ctx, id: number) {
  const [row] = await c
    .get('db')
    .select({ s: loggedSets })
    .from(loggedSets)
    .innerJoin(workoutExercises, eq(loggedSets.workoutExerciseId, workoutExercises.id))
    .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
    .where(and(eq(loggedSets.id, id), eq(workouts.userId, c.get('userId'))))
  if (!row) throw new HTTPException(404, { message: 'set not found' })
  return row.s
}

type PrevSet = { reps: number | null; weight: number | null; durationSec: number | null; distanceM: number | null; perSide: boolean }

/**
 * The most recent other session of this exercise on or before `date`
 * (completed sets only). Feeds the "last time" line and, since plans don't
 * carry weight, the weight pre-fill for new workouts.
 */
async function lastSession(c: Ctx, exerciseId: number, workout: { id: number; date: string }) {
  const db = c.get('db')
  const [prev] = await db
    .select({ weId: workoutExercises.id, date: workouts.date })
    .from(workoutExercises)
    .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
    .innerJoin(loggedSets, eq(loggedSets.workoutExerciseId, workoutExercises.id))
    .where(
      and(
        eq(workouts.userId, c.get('userId')),
        eq(workoutExercises.exerciseId, exerciseId),
        ne(workouts.id, workout.id),
        lte(workouts.date, workout.date),
        eq(loggedSets.completed, true),
      ),
    )
    .orderBy(desc(workouts.date), desc(workouts.id))
    .limit(1)
  if (!prev) return null
  const sets: PrevSet[] = await db
    .select({
      reps: loggedSets.reps,
      weight: loggedSets.weight,
      durationSec: loggedSets.durationSec,
      distanceM: loggedSets.distanceM,
      perSide: loggedSets.perSide,
    })
    .from(loggedSets)
    .where(and(eq(loggedSets.workoutExerciseId, prev.weId), eq(loggedSets.completed, true)))
    .orderBy(asc(loggedSets.position))
  return { date: prev.date, sets }
}

const weightAt = (prev: { sets: PrevSet[] } | null, i: number) =>
  prev?.sets.length ? prev.sets[Math.min(i, prev.sets.length - 1)].weight : null

async function loadWorkout(c: Ctx, id: number) {
  const db = c.get('db')
  const w = await ownWorkout(c, id)
  const wes = await db
    .select({ we: workoutExercises, exercise: exercises })
    .from(workoutExercises)
    .innerJoin(exercises, eq(workoutExercises.exerciseId, exercises.id))
    .where(eq(workoutExercises.workoutId, id))
    .orderBy(asc(workoutExercises.position))
  const ids = wes.map((r) => r.we.id)
  const sets = ids.length
    ? await db.select().from(loggedSets).where(inArray(loggedSets.workoutExerciseId, ids)).orderBy(asc(loggedSets.position))
    : []
  const previous = await Promise.all(wes.map(({ we }) => lastSession(c, we.exerciseId, w)))
  const settings = await settingsFor(c, wes.map((r) => r.exercise.id))
  return {
    ...w,
    exercises: wes.map(({ we, exercise }, i) => ({
      ...we,
      exercise: applySetting(exercise, settings.get(exercise.id)),
      sets: sets.filter((s) => s.workoutExerciseId === we.id),
      previous: previous[i],
    })),
  }
}

app.get('/', async (c) => {
  const { from, to } = c.req.query()
  const db = c.get('db')
  const rows = await db
    .select({
      ...getTableColumns(workouts),
      dayName: programDays.name,
      // list summaries: "8/12 sets · 4 exercises"
      setsDone: sql<number>`(select count(*) from ${loggedSets} ls join ${workoutExercises} we on ls.workout_exercise_id = we.id where we.workout_id = ${workouts.id} and ls.completed = 1)`,
      setsTotal: sql<number>`(select count(*) from ${loggedSets} ls join ${workoutExercises} we on ls.workout_exercise_id = we.id where we.workout_id = ${workouts.id})`,
      exerciseCount: sql<number>`(select count(*) from ${workoutExercises} we where we.workout_id = ${workouts.id})`,
    })
    .from(workouts)
    .leftJoin(programDays, eq(workouts.programDayId, programDays.id))
    .where(and(eq(workouts.userId, c.get('userId')), from ? gte(workouts.date, from) : undefined, to ? lte(workouts.date, to) : undefined))
    .orderBy(desc(workouts.date), desc(workouts.id))
  return c.json(rows)
})

app.get('/:id', async (c) => c.json(await loadWorkout(c, intParam(c, 'id'))))

// Start a workout, optionally from a program day (copies planned sets in as
// uncompleted logged sets to fill in).
app.post('/', async (c) => {
  const db = c.get('db')
  const b = await c.req.json<{ date: string; programDayId?: number | null }>()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date ?? '')) throw new HTTPException(400, { message: 'date must be YYYY-MM-DD' })
  if (b.programDayId != null) {
    const [ok] = await db
      .select({ id: programDays.id })
      .from(programDays)
      .innerJoin(programs, eq(programDays.programId, programs.id))
      .where(and(eq(programDays.id, b.programDayId), eq(programs.userId, c.get('userId'))))
    if (!ok) throw new HTTPException(404, { message: 'day not found' })
  }
  const [w] = await db
    .insert(workouts)
    .values({ userId: c.get('userId'), date: b.date, programDayId: b.programDayId ?? null, startedAt: new Date() })
    .returning()
  if (b.programDayId != null) {
    const des = await db
      .select()
      .from(dayExercises)
      .where(eq(dayExercises.programDayId, b.programDayId))
      .orderBy(asc(dayExercises.position))
    for (const de of des) {
      const [we] = await db
        .insert(workoutExercises)
        .values({ workoutId: w.id, exerciseId: de.exerciseId, position: de.position, notes: de.notes })
        .returning()
      const ps = await db.select().from(plannedSets).where(eq(plannedSets.dayExerciseId, de.id)).orderBy(asc(plannedSets.position))
      const prev = await lastSession(c, de.exerciseId, w)
      if (ps.length)
        await db.insert(loggedSets).values(
          ps.map((s, i) => ({
            workoutExerciseId: we.id,
            position: s.position,
            reps: s.reps,
            weight: weightAt(prev, i),
            durationSec: s.durationSec,
            distanceM: s.distanceM,
            perSide: s.perSide,
          })),
        )
    }
  }
  return c.json(await loadWorkout(c, w.id), 201)
})

app.patch('/:id', async (c) => {
  const w = await ownWorkout(c, intParam(c, 'id'))
  const b = await c.req.json<{ notes?: string; date?: string; finished?: boolean }>()
  await c
    .get('db')
    .update(workouts)
    .set({
      notes: b.notes,
      date: b.date,
      finishedAt: b.finished === undefined ? undefined : b.finished ? new Date() : null,
    })
    .where(eq(workouts.id, w.id))
  return c.json(await loadWorkout(c, w.id))
})

app.delete('/:id', async (c) => {
  const w = await ownWorkout(c, intParam(c, 'id'))
  await c.get('db').delete(workouts).where(eq(workouts.id, w.id))
  return c.body(null, 204)
})

// ── exercises & sets within a workout ───────────────────────────────────

app.post('/:id/exercises', async (c) => {
  const w = await loadWorkout(c, intParam(c, 'id'))
  const b = await c.req.json<{ exerciseId: number }>()
  const db = c.get('db')
  const [ex0] = await db
    .select()
    .from(exercises)
    .where(and(eq(exercises.id, b.exerciseId), or(isNull(exercises.userId), eq(exercises.userId, c.get('userId')))))
  if (!ex0) throw new HTTPException(404, { message: 'exercise not found' })
  const ex = applySetting(ex0, (await settingsFor(c, [ex0.id])).get(ex0.id))
  const [we] = await db
    .insert(workoutExercises)
    .values({ workoutId: w.id, exerciseId: ex.id, position: w.exercises.length })
    .returning()
  // unplanned exercise: per-side comes from the exercise's default
  const prev = await lastSession(c, ex.id, w)
  await db.insert(loggedSets).values({ workoutExerciseId: we.id, position: 0, perSide: ex.perSideDefault, weight: weightAt(prev, 0) })
  return c.json(await loadWorkout(c, w.id), 201)
})

app.delete('/exercises/:weId', async (c) => {
  const we = await ownWorkoutExercise(c, intParam(c, 'weId'))
  await c.get('db').delete(workoutExercises).where(eq(workoutExercises.id, we.id))
  return c.body(null, 204)
})

app.post('/exercises/:weId/sets', async (c) => {
  const db = c.get('db')
  const we = await ownWorkoutExercise(c, intParam(c, 'weId'))
  const existing = await db
    .select()
    .from(loggedSets)
    .where(eq(loggedSets.workoutExerciseId, we.id))
    .orderBy(desc(loggedSets.position))
  const last = existing[0]
  // new set defaults to a copy of the previous one
  const [row] = await db
    .insert(loggedSets)
    .values({
      workoutExerciseId: we.id,
      position: (last?.position ?? -1) + 1,
      reps: last?.reps,
      weight: last?.weight,
      durationSec: last?.durationSec,
      distanceM: last?.distanceM,
      perSide: last?.perSide ?? false,
    })
    .returning()
  return c.json(row, 201)
})

type SetPatch = Partial<Pick<typeof loggedSets.$inferInsert, 'reps' | 'weight' | 'durationSec' | 'distanceM' | 'perSide' | 'rpe' | 'completed'>>

app.patch('/sets/:setId', async (c) => {
  const s = await ownSet(c, intParam(c, 'setId'))
  const b = await c.req.json<SetPatch>()
  const [row] = await c
    .get('db')
    .update(loggedSets)
    .set({
      reps: b.reps,
      weight: b.weight,
      durationSec: b.durationSec,
      distanceM: b.distanceM,
      perSide: b.perSide,
      rpe: b.rpe,
      completed: b.completed,
    })
    .where(eq(loggedSets.id, s.id))
    .returning()
  return c.json(row)
})

app.delete('/sets/:setId', async (c) => {
  const s = await ownSet(c, intParam(c, 'setId'))
  await c.get('db').delete(loggedSets).where(eq(loggedSets.id, s.id))
  return c.body(null, 204)
})

export default app
