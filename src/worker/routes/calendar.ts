import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { daysBetween, resolveRange, scheduledOn, type Overrides, type Schedule } from '../../shared/schedule'
import { programDays, programs, schedulePauses, scheduleOverrides, scheduleSlots, users, workouts } from '../db/schema'
import type { AppEnv, Ctx } from '../env'

const app = new Hono<AppEnv>()
const DATE = /^\d{4}-\d{2}-\d{2}$/

const checkDate = (d: unknown, name = 'date'): string => {
  if (typeof d !== 'string' || !DATE.test(d)) throw new HTTPException(400, { message: `${name} must be YYYY-MM-DD` })
  return d
}

/** The user's active program with its days and schedule, or null. */
async function activeProgram(c: Ctx) {
  const db = c.get('db')
  const [u] = await db.select().from(users).where(eq(users.id, c.get('userId')))
  if (!u?.activeProgramId) return null
  const [p] = await db
    .select()
    .from(programs)
    .where(and(eq(programs.id, u.activeProgramId), eq(programs.userId, c.get('userId'))))
  if (!p) return null
  const days = await db.select({ id: programDays.id, name: programDays.name }).from(programDays).where(eq(programDays.programId, p.id))
  const slots = await db.select().from(scheduleSlots).where(eq(scheduleSlots.programId, p.id))
  const pauses = await db
    .select({ date: schedulePauses.date, days: schedulePauses.days })
    .from(schedulePauses)
    .where(eq(schedulePauses.programId, p.id))
  const schedule: Schedule = { kind: p.scheduleKind, anchor: p.scheduleAnchor, slots, pauses }
  return { program: p, days, schedule }
}

async function overridesIn(c: Ctx, from: string, to: string): Promise<Overrides> {
  const rows = await c
    .get('db')
    .select()
    .from(scheduleOverrides)
    .where(and(eq(scheduleOverrides.userId, c.get('userId')), gte(scheduleOverrides.date, from), lte(scheduleOverrides.date, to)))
  return new Map(rows.map((o) => [o.date, o.programDayId]))
}

/**
 * Set what a date shows. Choosing what the regular schedule already says there
 * clears the change instead of storing it, so switching back needs no "reset".
 */
async function setOverride(c: Ctx, date: string, programDayId: number | null) {
  const active = await activeProgram(c)
  const regular = active ? (scheduledOn(date, active.schedule)[0] ?? null) : null
  if (active && regular === programDayId) {
    await c
      .get('db')
      .delete(scheduleOverrides)
      .where(and(eq(scheduleOverrides.userId, c.get('userId')), eq(scheduleOverrides.date, date)))
    return
  }
  await c
    .get('db')
    .insert(scheduleOverrides)
    .values({ userId: c.get('userId'), date, programDayId })
    .onConflictDoUpdate({ target: [scheduleOverrides.userId, scheduleOverrides.date], set: { programDayId } })
}

// Scheduled days (active program + overrides) and logged workouts for [from, to].
app.get('/', async (c) => {
  const db = c.get('db')
  const userId = c.get('userId')
  const from = checkDate(c.req.query('from'), 'from')
  const to = checkDate(c.req.query('to'), 'to')
  if (daysBetween(from, to) > 400) throw new HTTPException(400, { message: 'range too large' })

  const logged = await db
    .select()
    .from(workouts)
    .where(and(eq(workouts.userId, userId), gte(workouts.date, from), lte(workouts.date, to)))
  const overrides = await overridesIn(c, from, to)
  const active = await activeProgram(c)

  const scheduled = active
    ? resolveRange(from, to, active.schedule, overrides).map((s) => ({
        ...s,
        overridden: overrides.has(s.date),
        // start date of a pushed-in rest (cycle "push back"), for undo
        pausedAt: (active.schedule.pauses ?? []).some((p) => p.date === s.date),
      }))
    : []

  // names for every day referenced (active program days + days of logged workouts from other programs)
  const extraIds = logged.flatMap((w) => w.programDayId ?? []).filter((id) => !active?.days.some((d) => d.id === id))
  const extra = extraIds.length
    ? await db.select({ id: programDays.id, name: programDays.name }).from(programDays).where(inArray(programDays.id, extraIds))
    : []

  return c.json({
    scheduled,
    workouts: logged,
    days: Object.fromEntries([...(active?.days ?? []), ...extra].map((d) => [d.id, d.name])),
    activeProgram: active && {
      id: active.program.id,
      name: active.program.name,
      scheduleKind: active.program.scheduleKind,
      days: active.days,
    },
  })
})

// One-off change for a date. programDayId null = rest. Must be a day of the active program.
app.put('/overrides/:date', async (c) => {
  const date = checkDate(c.req.param('date'))
  const b = await c.req.json<{ programDayId: number | null }>()
  if (b.programDayId != null) {
    const active = await activeProgram(c)
    if (!active?.days.some((d) => d.id === b.programDayId))
      throw new HTTPException(400, { message: 'day is not part of the current program' })
  }
  await setOverride(c, date, b.programDayId ?? null)
  return c.json({ ok: true })
})

// Back to the regular schedule for a date.
app.delete('/overrides/:date', async (c) => {
  await c
    .get('db')
    .delete(scheduleOverrides)
    .where(and(eq(scheduleOverrides.userId, c.get('userId')), eq(scheduleOverrides.date, checkDate(c.req.param('date')))))
  return c.body(null, 204)
})

// Move what's scheduled on `from` to `to`: `to` gets that day, `from` becomes rest.
app.post('/move', async (c) => {
  const b = await c.req.json<{ from: string; to: string }>()
  const from = checkDate(b.from, 'from')
  const to = checkDate(b.to, 'to')
  if (from === to) throw new HTTPException(400, { message: 'pick a different date' })
  const active = await activeProgram(c)
  if (!active) throw new HTTPException(400, { message: 'no current program' })
  const [dayId] = scheduledOn(from, active.schedule, await overridesIn(c, from, from))
  if (dayId == null) throw new HTTPException(400, { message: `nothing scheduled on ${from}` })
  await setOverride(c, to, dayId)
  await setOverride(c, from, null)
  return c.json({ ok: true })
})

// Push a repeating cycle back: insert N rest days (default 1) at `from`.
// `from` becomes rest, everything after shifts later, earlier dates are untouched.
app.post('/push', async (c) => {
  const b = await c.req.json<{ from: string; days?: number }>()
  const from = checkDate(b.from, 'from')
  const n = Math.max(1, Math.min(14, Math.floor(b.days ?? 1)))
  const active = await activeProgram(c)
  if (!active) throw new HTTPException(400, { message: 'no current program' })
  if (active.schedule.kind !== 'cycle' || !active.schedule.anchor)
    throw new HTTPException(400, { message: 'pushing back only applies to repeating cycles' })
  await c
    .get('db')
    .insert(schedulePauses)
    .values({ programId: active.program.id, date: from, days: n })
    .onConflictDoUpdate({ target: [schedulePauses.programId, schedulePauses.date], set: { days: sql`${schedulePauses.days} + ${n}` } })
  return c.json({ ok: true })
})

// Undo a push that starts on this date.
app.delete('/push/:date', async (c) => {
  const active = await activeProgram(c)
  if (!active) throw new HTTPException(400, { message: 'no current program' })
  await c
    .get('db')
    .delete(schedulePauses)
    .where(and(eq(schedulePauses.programId, active.program.id), eq(schedulePauses.date, checkDate(c.req.param('date')))))
  return c.body(null, 204)
})

export default app
