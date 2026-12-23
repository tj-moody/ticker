import { and, asc, desc, eq, getTableColumns, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import {
  exercises,
  logExercises,
  loggedSets,
  logs,
  plannedSets,
  programs,
  workoutExercises,
  workouts,
} from '../db/schema'
import { applySetting, settingsFor } from '../exerciseSettings'
import { intParam, type AppEnv, type Ctx } from '../env'

const app = new Hono<AppEnv>()

async function ownLog(c: Ctx, id: number) {
  const [w] = await c
    .get('db')
    .select()
    .from(logs)
    .where(and(eq(logs.id, id), eq(logs.userId, c.get('userId'))))
  if (!w) throw new HTTPException(404, { message: 'log not found' })
  return w
}

async function ownLogExercise(c: Ctx, id: number) {
  const [row] = await c
    .get('db')
    .select({ we: logExercises })
    .from(logExercises)
    .innerJoin(logs, eq(logExercises.logId, logs.id))
    .where(and(eq(logExercises.id, id), eq(logs.userId, c.get('userId'))))
  if (!row) throw new HTTPException(404, { message: 'log exercise not found' })
  return row.we
}

async function ownSet(c: Ctx, id: number) {
  const [row] = await c
    .get('db')
    .select({ s: loggedSets, finishedAt: logs.finishedAt })
    .from(loggedSets)
    .innerJoin(logExercises, eq(loggedSets.logExerciseId, logExercises.id))
    .innerJoin(logs, eq(logExercises.logId, logs.id))
    .where(and(eq(loggedSets.id, id), eq(logs.userId, c.get('userId'))))
  if (!row) throw new HTTPException(404, { message: 'set not found' })
  return row
}

type PrevSet = { reps: number | null; weight: number | null; durationSec: number | null; distanceM: number | null; perSide: boolean }

/**
 * The most recent session of this exercise before this log (completed sets
 * only), including one from earlier the same day. Feeds the "last time" line and, since plans don't
 * carry weight, the weight pre-fill for new logs.
 */
async function lastSession(c: Ctx, exerciseId: number, workout: { id: number; date: string }) {
  const db = c.get('db')
  const [prev] = await db
    .select({ weId: logExercises.id, date: logs.date })
    .from(logExercises)
    .innerJoin(logs, eq(logExercises.logId, logs.id))
    .innerJoin(loggedSets, eq(loggedSets.logExerciseId, logExercises.id))
    .where(
      and(
        eq(logs.userId, c.get('userId')),
        eq(logExercises.exerciseId, exerciseId),
        // on the same day, only logs started before this one
        or(lt(logs.date, workout.date), and(eq(logs.date, workout.date), lt(logs.id, workout.id))),
        eq(loggedSets.completed, true),
      ),
    )
    .orderBy(desc(logs.date), desc(logs.id))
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
    .where(and(eq(loggedSets.logExerciseId, prev.weId), eq(loggedSets.completed, true)))
    .orderBy(asc(loggedSets.position))
  return { date: prev.date, sets }
}

const weightAt = (prev: { sets: PrevSet[] } | null, i: number) =>
  prev?.sets.length ? prev.sets[Math.min(i, prev.sets.length - 1)].weight : null

const checkDate = (d: unknown) => {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new HTTPException(400, { message: 'date must be YYYY-MM-DD' })
}
const checkName = (n: unknown) => {
  if (typeof n !== 'string' || !n.trim()) throw new HTTPException(400, { message: 'name required' })
  return n.trim()
}

async function loadLog(c: Ctx, id: number) {
  const db = c.get('db')
  const w = await ownLog(c, id)
  const wes = await db
    .select({ we: logExercises, exercise: exercises })
    .from(logExercises)
    .innerJoin(exercises, eq(logExercises.exerciseId, exercises.id))
    .where(eq(logExercises.logId, id))
    .orderBy(asc(logExercises.position))
  const ids = wes.map((r) => r.we.id)
  const sets = ids.length
    ? await db.select().from(loggedSets).where(inArray(loggedSets.logExerciseId, ids)).orderBy(asc(loggedSets.position))
    : []
  const previous = await Promise.all(wes.map(({ we }) => lastSession(c, we.exerciseId, w)))
  const settings = await settingsFor(c, wes.map((r) => r.exercise.id))
  const [workout] = w.workoutId == null ? [] : await db.select({ name: workouts.name, notes: workouts.notes }).from(workouts).where(eq(workouts.id, w.workoutId))
  return {
    ...w,
    workoutName: workout?.name ?? null,
    workoutNotes: workout?.notes ?? null,
    exercises: wes.map(({ we, exercise }, i) => ({
      ...we,
      exercise: applySetting(exercise, settings.get(exercise.id)),
      sets: sets.filter((s) => s.logExerciseId === we.id),
      previous: previous[i],
    })),
  }
}

app.get('/', async (c) => {
  const { from, to } = c.req.query()
  const db = c.get('db')
  const rows = await db
    .select({
      ...getTableColumns(logs),
      workoutName: workouts.name,
      // list summaries: "8/12 sets · 4 exercises"
      setsDone: sql<number>`(select count(*) from ${loggedSets} ls join ${logExercises} le on ls.log_exercise_id = le.id where le.log_id = ${logs.id} and ls.completed = 1)`,
      setsTotal: sql<number>`(select count(*) from ${loggedSets} ls join ${logExercises} le on ls.log_exercise_id = le.id where le.log_id = ${logs.id})`,
      exerciseCount: sql<number>`(select count(*) from ${logExercises} le where le.log_id = ${logs.id})`,
    })
    .from(logs)
    .leftJoin(workouts, eq(logs.workoutId, workouts.id))
    .where(and(eq(logs.userId, c.get('userId')), from ? gte(logs.date, from) : undefined, to ? lte(logs.date, to) : undefined))
    .orderBy(desc(logs.date), desc(logs.id))
  return c.json(rows)
})

app.get('/:id', async (c) => c.json(await loadLog(c, intParam(c, 'id'))))

// Start a log, optionally from a workout (its planned sets are copied in as
// sets to fill in) and the program whose schedule it fulfils.
app.post('/', async (c) => {
  const db = c.get('db')
  const userId = c.get('userId')
  const b = await c.req.json<{ date: string; workoutId?: number | null; programId?: number | null; name?: string; notes?: string | null }>()
  checkDate(b.date)
  // a named activity: nothing to fill in, so it's finished from the start
  if (b.name !== undefined) {
    const [a] = await db.insert(logs).values({ userId, date: b.date, name: checkName(b.name), notes: b.notes ?? null, finishedAt: new Date() }).returning()
    return c.json(await loadLog(c, a.id), 201)
  }
  if (b.workoutId != null) {
    const [ok] = await db.select({ id: workouts.id }).from(workouts).where(and(eq(workouts.id, b.workoutId), eq(workouts.userId, userId)))
    if (!ok) throw new HTTPException(404, { message: 'workout not found' })
  }
  if (b.programId != null) {
    const [ok] = await db.select({ id: programs.id }).from(programs).where(and(eq(programs.id, b.programId), eq(programs.userId, userId)))
    if (!ok) throw new HTTPException(404, { message: 'program not found' })
  }
  const [w] = await db
    .insert(logs)
    .values({ userId, date: b.date, workoutId: b.workoutId ?? null, programId: b.programId ?? null, startedAt: new Date() })
    .returning()
  if (b.workoutId != null) {
    const items = await db.select().from(workoutExercises).where(eq(workoutExercises.workoutId, b.workoutId)).orderBy(asc(workoutExercises.position))
    for (const item of items) {
      const [we] = await db
        .insert(logExercises)
        .values({ logId: w.id, exerciseId: item.exerciseId, position: item.position, notes: item.notes, progress: item.progress })
        .returning()
      const ps = await db.select().from(plannedSets).where(eq(plannedSets.workoutExerciseId, item.id)).orderBy(asc(plannedSets.position))
      const prev = await lastSession(c, item.exerciseId, w)
      if (ps.length)
        await db.insert(loggedSets).values(
          ps.map((s, i) => ({
            logExerciseId: we.id,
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
  return c.json(await loadLog(c, w.id), 201)
})

app.patch('/:id', async (c) => {
  const w = await ownLog(c, intParam(c, 'id'))
  const b = await c.req.json<{ name?: string; notes?: string | null; date?: string; finished?: boolean }>()
  if (b.date !== undefined) checkDate(b.date)
  if (b.name !== undefined && w.name == null) throw new HTTPException(400, { message: 'only activities have a name' })
  await c
    .get('db')
    .update(logs)
    .set({
      name: b.name === undefined ? undefined : checkName(b.name),
      notes: b.notes,
      date: b.date,
      finishedAt: b.finished === undefined ? undefined : b.finished ? new Date() : null,
    })
    .where(eq(logs.id, w.id))
  return c.json(await loadLog(c, w.id))
})

app.delete('/:id', async (c) => {
  const w = await ownLog(c, intParam(c, 'id'))
  await c.get('db').delete(logs).where(eq(logs.id, w.id))
  return c.body(null, 204)
})

// ── exercises & sets within a log ───────────────────────────────────

app.post('/:id/exercises', async (c) => {
  const w = await loadLog(c, intParam(c, 'id'))
  const b = await c.req.json<{ exerciseId: number }>()
  const db = c.get('db')
  const [ex0] = await db
    .select()
    .from(exercises)
    .where(and(eq(exercises.id, b.exerciseId), or(isNull(exercises.userId), eq(exercises.userId, c.get('userId')))))
  if (!ex0) throw new HTTPException(404, { message: 'exercise not found' })
  const ex = applySetting(ex0, (await settingsFor(c, [ex0.id])).get(ex0.id))
  const [we] = await db
    .insert(logExercises)
    .values({ logId: w.id, exerciseId: ex.id, position: w.exercises.length })
    .returning()
  // unplanned exercise: per-side comes from the exercise's default
  const prev = await lastSession(c, ex.id, w)
  await db.insert(loggedSets).values({ logExerciseId: we.id, position: 0, perSide: ex.perSideDefault, weight: weightAt(prev, 0) })
  return c.json(await loadLog(c, w.id), 201)
})

app.patch('/exercises/:weId', async (c) => {
  const we = await ownLogExercise(c, intParam(c, 'weId'))
  const b = await c.req.json<{ progress?: boolean }>()
  if (typeof b.progress !== 'boolean') throw new HTTPException(400, { message: 'progress must be true or false' })
  const [row] = await c.get('db').update(logExercises).set({ progress: b.progress }).where(eq(logExercises.id, we.id)).returning()
  return c.json(row)
})

app.delete('/exercises/:weId', async (c) => {
  const we = await ownLogExercise(c, intParam(c, 'weId'))
  await c.get('db').delete(logExercises).where(eq(logExercises.id, we.id))
  return c.body(null, 204)
})

app.post('/exercises/:weId/sets', async (c) => {
  const db = c.get('db')
  const we = await ownLogExercise(c, intParam(c, 'weId'))
  const existing = await db
    .select()
    .from(loggedSets)
    .where(eq(loggedSets.logExerciseId, we.id))
    .orderBy(desc(loggedSets.position))
  const last = existing[0]
  // new set defaults to a copy of the previous one
  const [row] = await db
    .insert(loggedSets)
    .values({
      logExerciseId: we.id,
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
  const { s, finishedAt } = await ownSet(c, intParam(c, 'setId'))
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
      // when it was first checked off; a set filled in after finishing has no real time
      completedAt: b.completed === undefined || b.completed === s.completed ? undefined : b.completed && !finishedAt ? new Date() : null,
    })
    .where(eq(loggedSets.id, s.id))
    .returning()
  return c.json(row)
})

app.delete('/sets/:setId', async (c) => {
  const { s } = await ownSet(c, intParam(c, 'setId'))
  await c.get('db').delete(loggedSets).where(eq(loggedSets.id, s.id))
  return c.body(null, 204)
})

export default app
