import { and, asc, eq, inArray } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import {
  dayExercises,
  plannedSets,
  programDays,
  programs,
  scheduleSlots,
  users,
} from '../db/schema'
import { intParam, type AppEnv, type Ctx } from '../env'

const app = new Hono<AppEnv>()

async function ownProgram(c: Ctx, id: number) {
  const [p] = await c
    .get('db')
    .select()
    .from(programs)
    .where(and(eq(programs.id, id), eq(programs.userId, c.get('userId'))))
  if (!p) throw new HTTPException(404, { message: 'program not found' })
  return p
}

async function ownDay(c: Ctx, dayId: number) {
  const [row] = await c
    .get('db')
    .select({ day: programDays })
    .from(programDays)
    .innerJoin(programs, eq(programDays.programId, programs.id))
    .where(and(eq(programDays.id, dayId), eq(programs.userId, c.get('userId'))))
  if (!row) throw new HTTPException(404, { message: 'day not found' })
  return row.day
}

/** Full program tree: days -> exercises -> planned sets, plus schedule slots. */
export async function loadProgram(c: Ctx, id: number) {
  const db = c.get('db')
  const program = await ownProgram(c, id)
  const days = await db.select().from(programDays).where(eq(programDays.programId, id)).orderBy(asc(programDays.position))
  const dayIds = days.map((d) => d.id)
  const des = dayIds.length
    ? await db.select().from(dayExercises).where(inArray(dayExercises.programDayId, dayIds)).orderBy(asc(dayExercises.position))
    : []
  const deIds = des.map((d) => d.id)
  const sets = deIds.length
    ? await db.select().from(plannedSets).where(inArray(plannedSets.dayExerciseId, deIds)).orderBy(asc(plannedSets.position))
    : []
  const slots = await db.select().from(scheduleSlots).where(eq(scheduleSlots.programId, id)).orderBy(asc(scheduleSlots.position))
  return {
    ...program,
    slots,
    days: days.map((d) => ({
      ...d,
      exercises: des
        .filter((e) => e.programDayId === d.id)
        .map((e) => ({ ...e, sets: sets.filter((s) => s.dayExerciseId === e.id) })),
    })),
  }
}

// ── programs ────────────────────────────────────────────────────────────

app.get('/programs', async (c) => {
  const db = c.get('db')
  const rows = await db
    .select()
    .from(programs)
    .where(and(eq(programs.userId, c.get('userId')), eq(programs.archived, false)))
    .orderBy(asc(programs.name))
  const [u] = await db.select({ active: users.activeProgramId }).from(users).where(eq(users.id, c.get('userId')))
  return c.json(rows.map((p) => ({ ...p, active: p.id === u?.active })))
})

app.get('/programs/:id', async (c) => c.json(await loadProgram(c, intParam(c, 'id'))))

type ProgramInput = Partial<Pick<typeof programs.$inferInsert, 'name' | 'description' | 'scheduleKind' | 'scheduleAnchor'>>

app.post('/programs', async (c) => {
  const b = await c.req.json<ProgramInput>()
  if (!b.name?.trim()) throw new HTTPException(400, { message: 'name required' })
  const [row] = await c
    .get('db')
    .insert(programs)
    .values({
      userId: c.get('userId'),
      name: b.name.trim(),
      description: b.description,
      scheduleKind: b.scheduleKind ?? 'weekly',
      scheduleAnchor: b.scheduleAnchor,
    })
    .returning()
  return c.json(row, 201)
})

app.patch('/programs/:id', async (c) => {
  const id = intParam(c, 'id')
  await ownProgram(c, id)
  const b = await c.req.json<ProgramInput>()
  const [row] = await c
    .get('db')
    .update(programs)
    .set({ name: b.name, description: b.description, scheduleKind: b.scheduleKind, scheduleAnchor: b.scheduleAnchor })
    .where(eq(programs.id, id))
    .returning()
  return c.json(row)
})

app.delete('/programs/:id', async (c) => {
  const id = intParam(c, 'id')
  await ownProgram(c, id)
  await c.get('db').update(programs).set({ archived: true }).where(eq(programs.id, id))
  return c.body(null, 204)
})

app.post('/programs/:id/activate', async (c) => {
  const id = intParam(c, 'id')
  await ownProgram(c, id)
  await c.get('db').update(users).set({ activeProgramId: id }).where(eq(users.id, c.get('userId')))
  return c.json({ ok: true })
})

// Deep copy: program, days, exercises, planned sets, schedule.
app.post('/programs/:id/copy', async (c) => {
  const db = c.get('db')
  const src = await loadProgram(c, intParam(c, 'id'))
  const b = await c.req.json<{ name?: string }>().catch(() => ({}) as { name?: string })
  const [p] = await db
    .insert(programs)
    .values({
      userId: c.get('userId'),
      name: b.name?.trim() || `${src.name} (copy)`,
      description: src.description,
      copiedFromId: src.id,
      scheduleKind: src.scheduleKind,
      scheduleAnchor: src.scheduleAnchor,
    })
    .returning()
  const dayMap = new Map<number, number>()
  for (const d of src.days) {
    const [nd] = await db
      .insert(programDays)
      .values({ programId: p.id, name: d.name, position: d.position, notes: d.notes })
      .returning()
    dayMap.set(d.id, nd.id)
    for (const e of d.exercises) {
      const [ne] = await db
        .insert(dayExercises)
        .values({ programDayId: nd.id, exerciseId: e.exerciseId, position: e.position, supersetGroup: e.supersetGroup, notes: e.notes })
        .returning()
      if (e.sets.length)
        await db.insert(plannedSets).values(e.sets.map(({ id: _i, dayExerciseId: _d, ...s }) => ({ ...s, dayExerciseId: ne.id })))
    }
  }
  if (src.slots.length)
    await db.insert(scheduleSlots).values(
      src.slots.map((s) => ({
        programId: p.id,
        position: s.position,
        programDayId: s.programDayId == null ? null : dayMap.get(s.programDayId) ?? null,
      })),
    )
  return c.json(await loadProgram(c, p.id), 201)
})

// Replace the whole schedule. weekly: position = weekday 0-6; cycle: 0..N-1.
app.put('/programs/:id/schedule', async (c) => {
  const db = c.get('db')
  const id = intParam(c, 'id')
  const program = await loadProgram(c, id)
  const b = await c.req.json<{
    kind: 'weekly' | 'cycle'
    anchor?: string | null
    slots: { position: number; programDayId: number | null }[]
  }>()
  const validDays = new Set(program.days.map((d) => d.id))
  for (const s of b.slots) {
    if (s.programDayId != null && !validDays.has(s.programDayId))
      throw new HTTPException(400, { message: `day ${s.programDayId} not in program` })
    if (b.kind === 'weekly' && (s.position < 0 || s.position > 6))
      throw new HTTPException(400, { message: 'weekly positions must be 0-6' })
  }
  if (b.kind === 'cycle' && !b.anchor) throw new HTTPException(400, { message: 'cycle needs an anchor date' })
  await db.batch([
    db.update(programs).set({ scheduleKind: b.kind, scheduleAnchor: b.anchor ?? null }).where(eq(programs.id, id)),
    db.delete(scheduleSlots).where(eq(scheduleSlots.programId, id)),
    ...(b.slots.length
      ? [db.insert(scheduleSlots).values(b.slots.map((s) => ({ programId: id, position: s.position, programDayId: s.programDayId })))]
      : []),
  ])
  return c.json(await loadProgram(c, id))
})

// ── days ────────────────────────────────────────────────────────────────

app.post('/programs/:id/days', async (c) => {
  const id = intParam(c, 'id')
  const program = await loadProgram(c, id)
  const b = await c.req.json<{ name: string; notes?: string }>()
  if (!b.name?.trim()) throw new HTTPException(400, { message: 'name required' })
  const [row] = await c
    .get('db')
    .insert(programDays)
    .values({ programId: id, name: b.name.trim(), notes: b.notes, position: program.days.length })
    .returning()
  return c.json(row, 201)
})

app.patch('/days/:id', async (c) => {
  const day = await ownDay(c, intParam(c, 'id'))
  const b = await c.req.json<{ name?: string; notes?: string; position?: number }>()
  const [row] = await c.get('db').update(programDays).set(b).where(eq(programDays.id, day.id)).returning()
  return c.json(row)
})

app.delete('/days/:id', async (c) => {
  const day = await ownDay(c, intParam(c, 'id'))
  await c.get('db').delete(programDays).where(eq(programDays.id, day.id))
  return c.body(null, 204)
})

// Planned sets never carry weight: it varies session to session and is
// pre-filled from the last logged session instead (see POST /workouts).
type DayContents = {
  exerciseId: number
  notes?: string | null
  supersetGroup?: number | null
  sets: Omit<typeof plannedSets.$inferInsert, 'id' | 'dayExerciseId' | 'position'>[]
}[]

// Replace a day's exercises + planned sets in one go (what the editor saves).
app.put('/days/:id/exercises', async (c) => {
  const db = c.get('db')
  const day = await ownDay(c, intParam(c, 'id'))
  const items = await c.req.json<DayContents>()
  await db.delete(dayExercises).where(eq(dayExercises.programDayId, day.id))
  for (const [i, item] of items.entries()) {
    const [de] = await db
      .insert(dayExercises)
      .values({ programDayId: day.id, exerciseId: item.exerciseId, position: i, notes: item.notes, supersetGroup: item.supersetGroup })
      .returning()
    if (item.sets.length)
      await db.insert(plannedSets).values(item.sets.map((s, j) => ({ ...s, weight: null, position: j, dayExerciseId: de.id })))
  }
  return c.json(await loadProgram(c, day.programId))
})

export default app
