import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { plannedSets, programs, scheduleSlots, workoutExercises, workouts } from '../db/schema'
import { intParam, type AppEnv, type Ctx } from '../env'

// The workout library: reusable workouts ("Upper A") that programs schedule.
// One workout can be in several programs; editing it changes it everywhere.

const app = new Hono<AppEnv>()

export async function ownWorkout(c: Ctx, id: number) {
  const [w] = await c
    .get('db')
    .select()
    .from(workouts)
    .where(and(eq(workouts.id, id), eq(workouts.userId, c.get('userId'))))
  if (!w) throw new HTTPException(404, { message: 'workout not found' })
  return w
}

/** Programs (not deleted) whose schedule uses each of these workouts. */
async function usedIn(c: Ctx, ids: number[]) {
  if (!ids.length) return new Map<number, { id: number; name: string; active: boolean }[]>()
  const rows = await c
    .get('db')
    .selectDistinct({ workoutId: scheduleSlots.workoutId, id: programs.id, name: programs.name, active: programs.active })
    .from(scheduleSlots)
    .innerJoin(programs, eq(scheduleSlots.programId, programs.id))
    .where(and(inArray(scheduleSlots.workoutId, ids), eq(programs.archived, false)))
  const out = new Map<number, { id: number; name: string; active: boolean }[]>()
  for (const r of rows) out.set(r.workoutId!, [...(out.get(r.workoutId!) ?? []), { id: r.id, name: r.name, active: r.active }])
  return out
}

/** A workout with its exercises, planned sets, and the programs that use it. */
export async function loadWorkout(c: Ctx, id: number) {
  const db = c.get('db')
  const w = await ownWorkout(c, id)
  const items = await db.select().from(workoutExercises).where(eq(workoutExercises.workoutId, id)).orderBy(asc(workoutExercises.position))
  const sets = items.length
    ? await db
        .select()
        .from(plannedSets)
        .where(inArray(plannedSets.workoutExerciseId, items.map((i) => i.id)))
        .orderBy(asc(plannedSets.position))
    : []
  return {
    ...w,
    exercises: items.map((i) => ({ ...i, sets: sets.filter((s) => s.workoutExerciseId === i.id) })),
    programs: (await usedIn(c, [id])).get(id) ?? [],
  }
}

app.get('/', async (c) => {
  const db = c.get('db')
  const rows = await db
    .select({
      id: workouts.id,
      name: workouts.name,
      notes: workouts.notes,
      // spelled out: in a one-table select drizzle leaves ${workouts.id} unqualified, which the subquery would read as its own id
      exerciseCount: sql<number>`(select count(*) from ${workoutExercises} we where we.workout_id = "workouts"."id")`,
    })
    .from(workouts)
    .where(and(eq(workouts.userId, c.get('userId')), eq(workouts.archived, false)))
    .orderBy(asc(workouts.name))
  const used = await usedIn(c, rows.map((r) => r.id))
  return c.json(rows.map((r) => ({ ...r, programs: used.get(r.id) ?? [] })))
})

app.get('/:id', async (c) => c.json(await loadWorkout(c, intParam(c, 'id'))))

type Item = {
  exerciseId: number
  notes?: string | null
  supersetGroup?: number | null
  progress?: boolean
  sets: Omit<typeof plannedSets.$inferInsert, 'id' | 'workoutExerciseId' | 'position'>[]
}

/** Replace a workout's exercises + planned sets. Plans never carry weight. */
export async function writeItems(c: Ctx, workoutId: number, items: Item[]) {
  const db = c.get('db')
  await db.delete(workoutExercises).where(eq(workoutExercises.workoutId, workoutId))
  for (const [i, item] of items.entries()) {
    const [we] = await db
      .insert(workoutExercises)
      .values({ workoutId, exerciseId: item.exerciseId, position: i, notes: item.notes ?? null, supersetGroup: item.supersetGroup ?? null, progress: item.progress ?? true })
      .returning()
    if (item.sets?.length)
      await db.insert(plannedSets).values(item.sets.map((s, j) => ({ ...s, weight: null, position: j, workoutExerciseId: we.id })))
  }
}

app.post('/', async (c) => {
  const b = await c.req.json<{ name?: string; notes?: string | null; exercises?: Item[] }>()
  if (!b.name?.trim()) throw new HTTPException(400, { message: 'name required' })
  const [w] = await c
    .get('db')
    .insert(workouts)
    .values({ userId: c.get('userId'), name: b.name.trim(), notes: b.notes ?? null })
    .returning()
  if (b.exercises?.length) await writeItems(c, w.id, b.exercises)
  return c.json(await loadWorkout(c, w.id), 201)
})

app.patch('/:id', async (c) => {
  const w = await ownWorkout(c, intParam(c, 'id'))
  const b = await c.req.json<{ name?: string; notes?: string | null }>()
  if (b.name !== undefined && !b.name.trim()) throw new HTTPException(400, { message: 'name required' })
  await c
    .get('db')
    .update(workouts)
    .set({ name: b.name?.trim(), notes: b.notes })
    .where(eq(workouts.id, w.id))
  return c.json(await loadWorkout(c, w.id))
})

// Replace the exercises + planned sets (what the editor saves).
app.put('/:id/exercises', async (c) => {
  const w = await ownWorkout(c, intParam(c, 'id'))
  await writeItems(c, w.id, await c.req.json<Item[]>())
  return c.json(await loadWorkout(c, w.id))
})

// A separate copy, e.g. to make a variant without changing the original.
app.post('/:id/copy', async (c) => {
  const src = await loadWorkout(c, intParam(c, 'id'))
  const b = await c.req.json<{ name?: string }>().catch(() => ({}) as { name?: string })
  const [w] = await c
    .get('db')
    .insert(workouts)
    .values({ userId: c.get('userId'), name: b.name?.trim() || `${src.name} (copy)`, notes: src.notes })
    .returning()
  await writeItems(
    c,
    w.id,
    src.exercises.map((e) => ({
      exerciseId: e.exerciseId,
      notes: e.notes,
      supersetGroup: e.supersetGroup,
      progress: e.progress,
      sets: e.sets.map(({ id: _i, workoutExerciseId: _w, position: _p, ...s }) => s),
    })),
  )
  return c.json(await loadWorkout(c, w.id), 201)
})

// Soft delete (past logs keep pointing at it). Refused while a program schedules it.
app.delete('/:id', async (c) => {
  const w = await ownWorkout(c, intParam(c, 'id'))
  const progs = (await usedIn(c, [w.id])).get(w.id) ?? []
  if (progs.length)
    throw new HTTPException(409, { message: `Still scheduled in ${progs.map((p) => p.name).join(', ')}; take it out of the schedule first` })
  await c.get('db').update(workouts).set({ archived: true }).where(eq(workouts.id, w.id))
  return c.body(null, 204)
})

export default app
