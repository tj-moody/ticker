import { and, asc, countDistinct, desc, eq, isNull, max, or } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { dayExercises, exerciseSettings, exercises, programDays, programs, users, loggedSets, workoutExercises, workouts } from '../db/schema'
import { withSettings } from '../exerciseSettings'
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
  return c.json(await withSettings(c, rows))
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
  return c.json((await withSettings(c, [row]))[0])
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

// What an exercise tracks belongs to whoever owns it: your own exercises are
// yours to edit; the shared built-ins only an admin can change (for everyone).
app.patch('/:id', async (c) => {
  const b = await c.req.json<ExerciseInput>()
  const db = c.get('db')
  const userId = c.get('userId')
  const [ex] = await db.select().from(exercises).where(and(eq(exercises.id, intParam(c, 'id')), visible(userId)))
  if (!ex) throw new HTTPException(404, { message: 'exercise not found' })
  if (ex.userId !== userId) {
    const [me] = await db.select({ isAdmin: users.isAdmin }).from(users).where(eq(users.id, userId))
    if (!me?.isAdmin) throw new HTTPException(403, { message: 'built-in exercises can only be changed by an admin' })
  }
  const set = editable(b)
  if (set.name !== undefined && !set.name?.trim()) throw new HTTPException(400, { message: 'name required' })
  const [row] = await db.update(exercises).set({ ...set, name: set.name?.trim() }).where(eq(exercises.id, ex.id)).returning()
  return c.json((await withSettings(c, [row]))[0])
})

// Hide from pickers and the library (still shown wherever it's already used).
app.put('/:id/hidden', async (c) => {
  const { hidden } = await c.req.json<{ hidden: boolean }>()
  await c
    .get('db')
    .insert(exerciseSettings)
    .values({ userId: c.get('userId'), exerciseId: intParam(c, 'id'), hidden: !!hidden })
    .onConflictDoUpdate({ target: [exerciseSettings.userId, exerciseSettings.exerciseId], set: { hidden: !!hidden } })
  return c.json({ hidden: !!hidden })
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
  const db = c.get('db')
  const id = intParam(c, 'id')
  // a plan can't show a deleted exercise, so it has to come out of programs first
  const usedIn = await db
    .selectDistinct({ name: programs.name })
    .from(dayExercises)
    .innerJoin(programDays, eq(dayExercises.programDayId, programDays.id))
    .innerJoin(programs, eq(programDays.programId, programs.id))
    .where(and(eq(dayExercises.exerciseId, id), eq(programs.userId, c.get('userId')), eq(programs.archived, false)))
  if (usedIn.length)
    throw new HTTPException(409, { message: `Still used in ${usedIn.map((p) => p.name).join(', ')}; remove it there first` })
  // soft delete: logs may still reference it
  await db
    .update(exercises)
    .set({ archived: true })
    .where(and(eq(exercises.id, id), eq(exercises.userId, c.get('userId'))))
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
