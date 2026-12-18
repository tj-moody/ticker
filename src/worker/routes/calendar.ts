import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { daysBetween, resolveRange, scheduledOn, type Overrides, type Schedule } from '../../shared/schedule'
import { logs, programs, schedulePauses, scheduleOverrides, scheduleSlots, workouts } from '../db/schema'
import type { AppEnv, Ctx } from '../env'

// Every active program contributes its own entry per date. Changes (change /
// move / push back) apply to one program and leave the others alone.

const app = new Hono<AppEnv>()
const DATE = /^\d{4}-\d{2}-\d{2}$/

const checkDate = (d: unknown, name = 'date'): string => {
  if (typeof d !== 'string' || !DATE.test(d)) throw new HTTPException(400, { message: `${name} must be YYYY-MM-DD` })
  return d
}

type Loaded = { program: typeof programs.$inferSelect; schedule: Schedule }

async function loadSchedules(c: Ctx, ps: (typeof programs.$inferSelect)[]): Promise<Loaded[]> {
  if (!ps.length) return []
  const db = c.get('db')
  const ids = ps.map((p) => p.id)
  const slots = await db.select().from(scheduleSlots).where(inArray(scheduleSlots.programId, ids))
  const pauses = await db.select().from(schedulePauses).where(inArray(schedulePauses.programId, ids))
  return ps.map((p) => ({
    program: p,
    schedule: {
      kind: p.scheduleKind,
      anchor: p.scheduleAnchor,
      slots: slots.filter((s) => s.programId === p.id),
      pauses: pauses.filter((x) => x.programId === p.id).map((x) => ({ date: x.date, days: x.days })),
    },
  }))
}

async function activePrograms(c: Ctx) {
  const ps = await c
    .get('db')
    .select()
    .from(programs)
    .where(and(eq(programs.userId, c.get('userId')), eq(programs.active, true), eq(programs.archived, false)))
    .orderBy(programs.name)
  return loadSchedules(c, ps)
}

/** One of the user's programs (active or not) with its schedule. */
async function oneProgram(c: Ctx, id: unknown) {
  if (typeof id !== 'number' || !Number.isInteger(id)) throw new HTTPException(400, { message: 'programId required' })
  const ps = await c
    .get('db')
    .select()
    .from(programs)
    .where(and(eq(programs.id, id), eq(programs.userId, c.get('userId'))))
  if (!ps.length) throw new HTTPException(404, { message: 'program not found' })
  return (await loadSchedules(c, ps))[0]
}

async function overridesIn(c: Ctx, programIds: number[], from: string, to: string) {
  const out = new Map<number, Overrides>(programIds.map((id) => [id, new Map()]))
  if (!programIds.length) return out
  const rows = await c
    .get('db')
    .select()
    .from(scheduleOverrides)
    .where(and(inArray(scheduleOverrides.programId, programIds), gte(scheduleOverrides.date, from), lte(scheduleOverrides.date, to)))
  for (const o of rows) out.get(o.programId)!.set(o.date, o.workoutId)
  return out
}

/**
 * Set what a program shows on a date. Choosing what its regular schedule
 * already says there clears the change, so switching back needs no "reset".
 */
async function setOverride(c: Ctx, p: Loaded, date: string, workoutId: number | null) {
  const db = c.get('db')
  if (scheduledOn(date, p.schedule) === workoutId) {
    await db.delete(scheduleOverrides).where(and(eq(scheduleOverrides.programId, p.program.id), eq(scheduleOverrides.date, date)))
    return
  }
  await db
    .insert(scheduleOverrides)
    .values({ programId: p.program.id, date, workoutId })
    .onConflictDoUpdate({ target: [scheduleOverrides.programId, scheduleOverrides.date], set: { workoutId } })
}

// For [from, to]: what each active program schedules per date, and the logs.
app.get('/', async (c) => {
  const db = c.get('db')
  const userId = c.get('userId')
  const from = checkDate(c.req.query('from'), 'from')
  const to = checkDate(c.req.query('to'), 'to')
  if (daysBetween(from, to) > 400) throw new HTTPException(400, { message: 'range too large' })

  const logged = await db
    .select()
    .from(logs)
    .where(and(eq(logs.userId, userId), gte(logs.date, from), lte(logs.date, to)))
  const active = await activePrograms(c)
  const overrides = await overridesIn(c, active.map((a) => a.program.id), from, to)

  // scheduled[date]: one entry per active program with a workout or a change that day
  const scheduled: Record<string, { programId: number; workoutId: number | null; overridden: boolean; pausedAt: boolean }[]> = {}
  for (const a of active) {
    const o = overrides.get(a.program.id)!
    for (const s of resolveRange(from, to, a.schedule, o)) {
      const overridden = o.has(s.date)
      // start date of a pushed-in rest (cycle "push back"), for undo
      const pausedAt = (a.schedule.pauses ?? []).some((p) => p.date === s.date)
      if (s.workoutId == null && !overridden && !pausedAt) continue
      ;(scheduled[s.date] ??= []).push({ programId: a.program.id, workoutId: s.workoutId, overridden, pausedAt })
    }
  }

  // names for every workout referenced: scheduled, logged, or in an active program
  const ids = new Set<number>()
  for (const list of Object.values(scheduled)) for (const e of list) if (e.workoutId != null) ids.add(e.workoutId)
  for (const l of logged) if (l.workoutId != null) ids.add(l.workoutId)
  for (const a of active) for (const s of a.schedule.slots) if (s.workoutId != null) ids.add(s.workoutId)
  const names = ids.size
    ? await db.select({ id: workouts.id, name: workouts.name }).from(workouts).where(inArray(workouts.id, [...ids]))
    : []

  return c.json({
    scheduled,
    logs: logged,
    workouts: Object.fromEntries(names.map((w) => [w.id, w.name])),
    programs: active.map((a) => ({
      id: a.program.id,
      name: a.program.name,
      scheduleKind: a.program.scheduleKind,
      // the workouts this program uses, offered by "Change to"
      workoutIds: [...new Set(a.schedule.slots.flatMap((s) => (s.workoutId == null ? [] : [s.workoutId])))],
    })),
  })
})

// One-off change for one program on a date. workoutId null = rest.
app.put('/overrides/:date', async (c) => {
  const date = checkDate(c.req.param('date'))
  const b = await c.req.json<{ programId: number; workoutId: number | null }>()
  const p = await oneProgram(c, b.programId)
  if (b.workoutId != null) {
    const [ok] = await c
      .get('db')
      .select({ id: workouts.id })
      .from(workouts)
      .where(and(eq(workouts.id, b.workoutId), eq(workouts.userId, c.get('userId'))))
    if (!ok) throw new HTTPException(404, { message: 'workout not found' })
  }
  await setOverride(c, p, date, b.workoutId ?? null)
  return c.json({ ok: true })
})

// Back to the program's regular schedule for a date. ?programId=
app.delete('/overrides/:date', async (c) => {
  const p = await oneProgram(c, Number(c.req.query('programId')))
  await c
    .get('db')
    .delete(scheduleOverrides)
    .where(and(eq(scheduleOverrides.programId, p.program.id), eq(scheduleOverrides.date, checkDate(c.req.param('date')))))
  return c.body(null, 204)
})

// Move one program's workout from `from` to `to`: `to` gets it, `from` becomes rest (for that program).
app.post('/move', async (c) => {
  const b = await c.req.json<{ programId: number; from: string; to: string }>()
  const from = checkDate(b.from, 'from')
  const to = checkDate(b.to, 'to')
  if (from === to) throw new HTTPException(400, { message: 'pick a different date' })
  const p = await oneProgram(c, b.programId)
  const o = (await overridesIn(c, [p.program.id], from, from)).get(p.program.id)
  const workoutId = scheduledOn(from, p.schedule, o)
  if (workoutId == null) throw new HTTPException(400, { message: `nothing scheduled on ${from}` })
  await setOverride(c, p, to, workoutId)
  await setOverride(c, p, from, null)
  return c.json({ ok: true })
})

// Push one program's cycle back: insert N rest days (default 1) at `from`.
// `from` becomes rest and later dates shift; earlier dates and other programs are untouched.
app.post('/push', async (c) => {
  const b = await c.req.json<{ programId: number; from: string; days?: number }>()
  const from = checkDate(b.from, 'from')
  const n = Math.max(1, Math.min(14, Math.floor(b.days ?? 1)))
  const p = await oneProgram(c, b.programId)
  if (p.schedule.kind !== 'cycle' || !p.schedule.anchor)
    throw new HTTPException(400, { message: 'pushing back only applies to repeating cycles' })
  await c
    .get('db')
    .insert(schedulePauses)
    .values({ programId: p.program.id, date: from, days: n })
    .onConflictDoUpdate({ target: [schedulePauses.programId, schedulePauses.date], set: { days: sql`${schedulePauses.days} + ${n}` } })
  return c.json({ ok: true })
})

// Undo a push that starts on this date. ?programId=
app.delete('/push/:date', async (c) => {
  const p = await oneProgram(c, Number(c.req.query('programId')))
  await c
    .get('db')
    .delete(schedulePauses)
    .where(and(eq(schedulePauses.programId, p.program.id), eq(schedulePauses.date, checkDate(c.req.param('date')))))
  return c.body(null, 204)
})

export default app
