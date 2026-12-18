import { and, eq, gte, inArray, lte } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { resolveRange, daysBetween, type Overrides } from '../../shared/schedule'
import { programDays, programs, scheduleOverrides, scheduleSlots, users, workouts } from '../db/schema'
import type { AppEnv } from '../env'

const app = new Hono<AppEnv>()
const DATE = /^\d{4}-\d{2}-\d{2}$/

// Scheduled days (from the active program + overrides) and logged workouts
// for [from, to].
app.get('/', async (c) => {
  const db = c.get('db')
  const userId = c.get('userId')
  const { from, to } = c.req.query()
  if (!from || !to || !DATE.test(from) || !DATE.test(to)) throw new HTTPException(400, { message: 'from/to must be YYYY-MM-DD' })
  if (daysBetween(from, to) > 400) throw new HTTPException(400, { message: 'range too large' })

  const [u] = await db.select().from(users).where(eq(users.id, userId))
  const logged = await db
    .select()
    .from(workouts)
    .where(and(eq(workouts.userId, userId), gte(workouts.date, from), lte(workouts.date, to)))
  const ovRows = await db
    .select()
    .from(scheduleOverrides)
    .where(and(eq(scheduleOverrides.userId, userId), gte(scheduleOverrides.date, from), lte(scheduleOverrides.date, to)))
  const overrides: Overrides = new Map(ovRows.map((o) => [o.date, o.programDayId]))

  let scheduled: { date: string; programDayIds: number[] }[] = []
  if (u?.activeProgramId) {
    const [p] = await db.select().from(programs).where(eq(programs.id, u.activeProgramId))
    if (p) {
      const slots = await db.select().from(scheduleSlots).where(eq(scheduleSlots.programId, p.id))
      scheduled = resolveRange(from, to, { kind: p.scheduleKind, anchor: p.scheduleAnchor, slots }, overrides)
    }
  }

  const dayIds = [...new Set([...scheduled.flatMap((s) => s.programDayIds), ...logged.flatMap((w) => w.programDayId ?? [])])]
  const days = dayIds.length
    ? await db.select({ id: programDays.id, name: programDays.name }).from(programDays).where(inArray(programDays.id, dayIds))
    : []

  return c.json({ scheduled, workouts: logged, days: Object.fromEntries(days.map((d) => [d.id, d.name])) })
})

// Set/clear a one-off override for a date. programDayId null = rest.
app.put('/overrides/:date', async (c) => {
  const date = c.req.param('date')
  if (!DATE.test(date)) throw new HTTPException(400, { message: 'bad date' })
  const b = await c.req.json<{ programDayId: number | null }>()
  await c
    .get('db')
    .insert(scheduleOverrides)
    .values({ userId: c.get('userId'), date, programDayId: b.programDayId })
    .onConflictDoUpdate({ target: [scheduleOverrides.userId, scheduleOverrides.date], set: { programDayId: b.programDayId } })
  return c.json({ ok: true })
})

app.delete('/overrides/:date', async (c) => {
  await c
    .get('db')
    .delete(scheduleOverrides)
    .where(and(eq(scheduleOverrides.userId, c.get('userId')), eq(scheduleOverrides.date, c.req.param('date'))))
  return c.body(null, 204)
})

export default app
