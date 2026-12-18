import { and, asc, countDistinct, desc, eq, isNull, max, or } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { exercises, loggedSets, workoutExercises, workouts } from '../db/schema'
import { intParam, type AppEnv } from '../env'

const app = new Hono<AppEnv>()

const visible = (userId: number) =>
  and(or(isNull(exercises.userId), eq(exercises.userId, userId)), eq(exercises.archived, false))

type ExerciseInput = Partial<typeof exercises.$inferInsert>
const editable = (b: ExerciseInput) => ({
  name: b.name,
  category: b.category,
  equipment: b.equipment,
  mechanic: b.mechanic,
  primaryMuscles: b.primaryMuscles,
  secondaryMuscles: b.secondaryMuscles,
  instructions: b.instructions,
  tracksWeight: b.tracksWeight,
  tracksReps: b.tracksReps,
  tracksTime: b.tracksTime,
  tracksDistance: b.tracksDistance,
  perSideDefault: b.perSideDefault,
  longDistance: b.longDistance,
})

app.get('/', async (c) => {
  const db = c.get('db')
  const rows = await db.select().from(exercises).where(visible(c.get('userId'))).orderBy(asc(exercises.name))
  return c.json(rows)
})

// Exercises with at least one completed set, most recently trained first.
// Registered before '/:id' so "logged" isn't read as an id.
app.get('/logged', async (c) => {
  const rows = await c
    .get('db')
    .select({
      id: workoutExercises.exerciseId,
      lastDate: max(workouts.date),
      sessions: countDistinct(workouts.id),
    })
    .from(loggedSets)
    .innerJoin(workoutExercises, eq(loggedSets.workoutExerciseId, workoutExercises.id))
    .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
    .where(and(eq(workouts.userId, c.get('userId')), eq(loggedSets.completed, true)))
    .groupBy(workoutExercises.exerciseId)
    .orderBy(desc(max(workouts.date)))
  return c.json(rows)
})

app.get('/:id', async (c) => {
  const db = c.get('db')
  const [row] = await db
    .select()
    .from(exercises)
    .where(and(eq(exercises.id, intParam(c, 'id')), visible(c.get('userId'))))
  if (!row) throw new HTTPException(404, { message: 'exercise not found' })
  return c.json(row)
})

app.post('/', async (c) => {
  const b = await c.req.json<ExerciseInput>()
  if (!b.name?.trim()) throw new HTTPException(400, { message: 'name required' })
  const [row] = await c
    .get('db')
    .insert(exercises)
    .values({ ...editable(b), name: b.name.trim(), userId: c.get('userId') })
    .returning()
  return c.json(row, 201)
})

// Built-ins are read-only; edit a copy instead (POST /:id/fork).
app.patch('/:id', async (c) => {
  const b = await c.req.json<ExerciseInput>()
  const [row] = await c
    .get('db')
    .update(exercises)
    .set(editable(b))
    .where(and(eq(exercises.id, intParam(c, 'id')), eq(exercises.userId, c.get('userId'))))
    .returning()
  if (!row) throw new HTTPException(404, { message: 'not found or not editable' })
  return c.json(row)
})

app.post('/:id/fork', async (c) => {
  const db = c.get('db')
  const [src] = await db
    .select()
    .from(exercises)
    .where(and(eq(exercises.id, intParam(c, 'id')), visible(c.get('userId'))))
  if (!src) throw new HTTPException(404, { message: 'exercise not found' })
  const { id: _id, sourceId: _s, createdAt: _c, ...rest } = src
  const [row] = await db.insert(exercises).values({ ...rest, userId: c.get('userId') }).returning()
  return c.json(row, 201)
})

app.delete('/:id', async (c) => {
  // soft delete: logs may still reference it
  await c
    .get('db')
    .update(exercises)
    .set({ archived: true })
    .where(and(eq(exercises.id, intParam(c, 'id')), eq(exercises.userId, c.get('userId'))))
  return c.body(null, 204)
})

// Every logged set for this exercise, newest first. Progress views derive
// top set / e1RM / volume / best time etc. from these rows.
app.get('/:id/history', async (c) => {
  const rows = await c
    .get('db')
    .select({
      workoutId: workouts.id,
      date: workouts.date,
      position: loggedSets.position,
      reps: loggedSets.reps,
      weight: loggedSets.weight,
      durationSec: loggedSets.durationSec,
      distanceM: loggedSets.distanceM,
      perSide: loggedSets.perSide,
      rpe: loggedSets.rpe,
    })
    .from(loggedSets)
    .innerJoin(workoutExercises, eq(loggedSets.workoutExerciseId, workoutExercises.id))
    .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
    .where(
      and(
        eq(workoutExercises.exerciseId, intParam(c, 'id')),
        eq(workouts.userId, c.get('userId')),
        eq(loggedSets.completed, true),
      ),
    )
    .orderBy(desc(workouts.date), asc(workoutExercises.position), asc(loggedSets.position))
  return c.json(rows)
})

export default app
