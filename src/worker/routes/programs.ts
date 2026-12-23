import { and, asc, eq, inArray } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { toRows, toSlots, type Slot } from '../../shared/schedule'
import { inserts } from '../db/bulk'
import { programs, schedulePauses, scheduleSlots, workouts } from '../db/schema'
import { intParam, type AppEnv, type Ctx } from '../env'

// Programs are schedules of workouts from the library. Any number can be
// active at once; the calendar and Log page show all of them.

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

/** Program with its schedule slots and the workouts they use ({id, name}). */
export async function loadProgram(c: Ctx, id: number) {
  const db = c.get('db')
  const program = await ownProgram(c, id)
  const slots = await db.select().from(scheduleSlots).where(eq(scheduleSlots.programId, id)).orderBy(asc(scheduleSlots.position), asc(scheduleSlots.sort))
  // each once, in schedule order
  const ids = [...new Set(slots.flatMap((s) => (s.workoutId == null ? [] : [s.workoutId])))]
  const used = ids.length
    ? await db.select({ id: workouts.id, name: workouts.name }).from(workouts).where(inArray(workouts.id, ids))
    : []
  return { ...program, slots: toSlots(slots), workouts: ids.flatMap((i) => used.find((w) => w.id === i) ?? []) }
}

app.get('/programs', async (c) => {
  const rows = await c
    .get('db')
    .select()
    .from(programs)
    .where(and(eq(programs.userId, c.get('userId')), eq(programs.archived, false)))
    .orderBy(asc(programs.name))
  // every slot of the user's programs in one query (a join, so no bound-parameter limit)
  const slots = await c
    .get('db')
    .select({ programId: scheduleSlots.programId, position: scheduleSlots.position, workoutId: scheduleSlots.workoutId })
    .from(scheduleSlots)
    .innerJoin(programs, eq(programs.id, scheduleSlots.programId))
    .where(and(eq(programs.userId, c.get('userId')), eq(programs.archived, false)))
    .orderBy(asc(scheduleSlots.position), asc(scheduleSlots.sort))
  return c.json(
    rows.map((p) => ({
      ...p,
      slots: toSlots(slots.filter((s) => s.programId === p.id)),
    })),
  )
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
    .set({ name: b.name?.trim() || undefined, description: b.description })
    .where(eq(programs.id, id))
    .returning()
  return c.json(row)
})

app.delete('/programs/:id', async (c) => {
  const id = intParam(c, 'id')
  await ownProgram(c, id)
  await c.get('db').update(programs).set({ archived: true, active: false }).where(eq(programs.id, id))
  return c.body(null, 204)
})

// Turn a program on or off. Several can be active at once.
app.put('/programs/:id/active', async (c) => {
  const id = intParam(c, 'id')
  await ownProgram(c, id)
  const { active } = await c.req.json<{ active: boolean }>()
  await c.get('db').update(programs).set({ active: !!active }).where(eq(programs.id, id))
  return c.json({ active: !!active })
})

export const slotRows = (programId: number, slots: Slot[]) =>
  slots.flatMap((s) => toRows(s.workoutIds).map((r) => ({ programId, position: s.position, ...r })))

// Copy the program and its schedule. Workouts are shared, not duplicated.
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
  for (const q of inserts(db, scheduleSlots, slotRows(p.id, src.slots))) await q
  const pauses = await db.select().from(schedulePauses).where(eq(schedulePauses.programId, src.id))
  if (pauses.length) await db.insert(schedulePauses).values(pauses.map((x) => ({ programId: p.id, date: x.date, days: x.days })))
  return c.json(await loadProgram(c, p.id), 201)
})

// Replace the schedule. weekly: position = weekday 0-6; cycle: 0..N-1.
// One slot per position, with its workouts in order (none = rest).
app.put('/programs/:id/schedule', async (c) => {
  const db = c.get('db')
  const id = intParam(c, 'id')
  await ownProgram(c, id)
  const b = await c.req.json<{
    kind: 'weekly' | 'cycle'
    anchor?: string | null
    slots: Slot[]
  }>()
  const ids = [...new Set(b.slots.flatMap((s) => s.workoutIds))]
  const mine = ids.length
    ? await db
        .select({ id: workouts.id })
        .from(workouts)
        .where(and(inArray(workouts.id, ids), eq(workouts.userId, c.get('userId'))))
    : []
  if (mine.length !== ids.length) throw new HTTPException(400, { message: 'schedule uses a workout that is not yours' })
  const seen = new Set<number>()
  for (const s of b.slots) {
    if (seen.has(s.position)) throw new HTTPException(400, { message: `position ${s.position} is listed twice` })
    seen.add(s.position)
    if (new Set(s.workoutIds).size !== s.workoutIds.length) throw new HTTPException(400, { message: 'a workout can only be on a day once' })
    if (b.kind === 'weekly' && (s.position < 0 || s.position > 6))
      throw new HTTPException(400, { message: 'weekly positions must be 0-6' })
  }
  if (b.kind === 'cycle' && !b.anchor) throw new HTTPException(400, { message: 'cycle needs an anchor date' })
  await db.batch([
    db.update(programs).set({ scheduleKind: b.kind, scheduleAnchor: b.kind === 'cycle' ? b.anchor : null }).where(eq(programs.id, id)),
    db.delete(scheduleSlots).where(eq(scheduleSlots.programId, id)),
    ...inserts(db, scheduleSlots, slotRows(id, b.slots)),
  ])
  return c.json(await loadProgram(c, id))
})

export default app
