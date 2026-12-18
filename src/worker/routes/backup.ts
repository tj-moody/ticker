import type { BatchItem } from 'drizzle-orm/batch'
import { and, asc, eq, inArray, isNull, max } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import {
  dayExercises,
  exerciseSettings,
  exercises,
  loggedSets,
  plannedSets,
  programDays,
  programs,
  schedulePauses,
  scheduleOverrides,
  scheduleSlots,
  users,
  workoutExercises,
  workouts,
} from '../db/schema'
import type { AppEnv, Ctx, getDb } from '../env'

// Full account backup: settings, custom exercises, hidden list, every program
// (days, plans, schedule, pauses), calendar changes and all workout history.
//
// Ids inside the file are only references within the file. Built-in exercises
// are referenced as `fedb:<free-exercise-db id>` so a backup restores into any
// database; custom exercises as `custom:<n>`, defined in `exercises`.
//
// Restore REPLACES all of the account's data with the file's, in one D1 batch:
// it fully succeeds or changes nothing.

const FORMAT = 'ticker.backup'
const VERSION = 1

type Bool = boolean
interface SetRow {
  reps: number | null
  weight: number | null
  durationSec: number | null
  distanceM: number | null
  perSide: Bool
  rpe: number | null
}
export interface Backup {
  format: typeof FORMAT
  version: number
  exportedAt: string
  settings: { units: 'kg' | 'lb'; distanceUnits: 'metric' | 'imperial'; restSec: number }
  exercises: {
    key: string
    name: string
    category: string | null
    equipment: string | null
    mechanic: string | null
    primaryMuscles: string[]
    secondaryMuscles: string[]
    instructions: string[]
    images: string[]
    tracksWeight: Bool
    tracksReps: Bool
    tracksTime: Bool
    tracksDistance: Bool
    perSideDefault: Bool
    longDistance: Bool
    archived: Bool
  }[]
  hidden: string[] // exercise keys
  activeProgram: string | null // program key
  programs: {
    key: string
    name: string
    description: string | null
    archived: Bool
    scheduleKind: 'weekly' | 'cycle'
    scheduleAnchor: string | null
    days: {
      key: string
      name: string
      notes: string | null
      exercises: { exercise: string; notes: string | null; supersetGroup: number | null; sets: (SetRow & { restSec: number | null })[] }[]
    }[]
    slots: { position: number; day: string | null }[]
    pauses: { date: string; days: number }[]
  }[]
  overrides: { date: string; day: string | null }[]
  workouts: {
    date: string
    day: string | null
    startedAt: string | null
    finishedAt: string | null
    notes: string | null
    exercises: { exercise: string; notes: string | null; sets: (SetRow & { completed: Bool })[] }[]
  }[]
}

const app = new Hono<AppEnv>()

const setRow = (s: SetRow): SetRow => ({
  reps: s.reps,
  weight: s.weight,
  durationSec: s.durationSec,
  distanceM: s.distanceM,
  perSide: s.perSide,
  rpe: s.rpe,
})
const iso = (d: Date | null) => (d ? d.toISOString() : null)
const byPos = <T extends { position: number }>(a: T, b: T) => a.position - b.position

// ── export ──────────────────────────────────────────────────────────────

app.get('/export', async (c) => {
  const db = c.get('db')
  const userId = c.get('userId')
  const [me] = await db.select().from(users).where(eq(users.id, userId))

  const progs = await db.select().from(programs).where(eq(programs.userId, userId)).orderBy(asc(programs.id))
  const pIds = progs.map((p) => p.id)
  const days = pIds.length ? await db.select().from(programDays).where(inArray(programDays.programId, pIds)) : []
  const dIds = days.map((d) => d.id)
  const slots = pIds.length ? await db.select().from(scheduleSlots).where(inArray(scheduleSlots.programId, pIds)) : []
  const pauses = pIds.length ? await db.select().from(schedulePauses).where(inArray(schedulePauses.programId, pIds)) : []
  const des = dIds.length ? await db.select().from(dayExercises).where(inArray(dayExercises.programDayId, dIds)) : []
  const ps = des.length ? await inChunks(des.map((d) => d.id), (ids) => db.select().from(plannedSets).where(inArray(plannedSets.dayExerciseId, ids))) : []
  const overrides = await db.select().from(scheduleOverrides).where(eq(scheduleOverrides.userId, userId))
  const ws = await db.select().from(workouts).where(eq(workouts.userId, userId)).orderBy(asc(workouts.date), asc(workouts.id))
  const wes = ws.length ? await inChunks(ws.map((w) => w.id), (ids) => db.select().from(workoutExercises).where(inArray(workoutExercises.workoutId, ids))) : []
  const ls = wes.length ? await inChunks(wes.map((w) => w.id), (ids) => db.select().from(loggedSets).where(inArray(loggedSets.workoutExerciseId, ids))) : []
  const hidden = await db.select().from(exerciseSettings).where(and(eq(exerciseSettings.userId, userId), eq(exerciseSettings.hidden, true)))

  // every exercise the backup mentions, plus all of the user's own (deleted ones too, if history uses them)
  const usedIds = new Set([...des.map((d) => d.exerciseId), ...wes.map((w) => w.exerciseId), ...hidden.map((h) => h.exerciseId)])
  const own = await db.select().from(exercises).where(eq(exercises.userId, userId))
  const ownIds = new Set(own.map((e) => e.id))
  const builtinIds = [...usedIds].filter((id) => !ownIds.has(id))
  const builtins = builtinIds.length
    ? await inChunks(builtinIds, (ids) => db.select({ id: exercises.id, sourceId: exercises.sourceId }).from(exercises).where(and(inArray(exercises.id, ids), isNull(exercises.userId))))
    : []
  const exKey = new Map<number, string>()
  for (const b of builtins) if (b.sourceId) exKey.set(b.id, `fedb:${b.sourceId}`)
  const ownKept = own.filter((e) => !e.archived || usedIds.has(e.id))
  ownKept.forEach((e, i) => exKey.set(e.id, `custom:${i + 1}`))
  const key = (id: number) => {
    const k = exKey.get(id)
    if (!k) throw new HTTPException(500, { message: `exercise ${id} has no stable reference` })
    return k
  }
  const progKey = new Map(progs.map((p, i) => [p.id, `p${i + 1}`]))
  const dayKey = new Map(days.map((d, i) => [d.id, `d${i + 1}`]))
  const dk = (id: number | null) => (id == null ? null : (dayKey.get(id) ?? null))

  const file: Backup = {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    settings: { units: me.units, distanceUnits: me.distanceUnits, restSec: me.restSec },
    exercises: ownKept.map((e) => ({
      key: key(e.id),
      name: e.name,
      category: e.category,
      equipment: e.equipment,
      mechanic: e.mechanic,
      primaryMuscles: e.primaryMuscles,
      secondaryMuscles: e.secondaryMuscles,
      instructions: e.instructions,
      images: e.images,
      tracksWeight: e.tracksWeight,
      tracksReps: e.tracksReps,
      tracksTime: e.tracksTime,
      tracksDistance: e.tracksDistance,
      perSideDefault: e.perSideDefault,
      longDistance: e.longDistance,
      archived: e.archived,
    })),
    hidden: hidden.filter((h) => exKey.has(h.exerciseId)).map((h) => key(h.exerciseId)),
    activeProgram: me.activeProgramId != null ? (progKey.get(me.activeProgramId) ?? null) : null,
    programs: progs.map((p) => ({
      key: progKey.get(p.id)!,
      name: p.name,
      description: p.description,
      archived: p.archived,
      scheduleKind: p.scheduleKind,
      scheduleAnchor: p.scheduleAnchor,
      days: days
        .filter((d) => d.programId === p.id)
        .sort(byPos)
        .map((d) => ({
          key: dayKey.get(d.id)!,
          name: d.name,
          notes: d.notes,
          exercises: des
            .filter((de) => de.programDayId === d.id)
            .sort(byPos)
            .map((de) => ({
              exercise: key(de.exerciseId),
              notes: de.notes,
              supersetGroup: de.supersetGroup,
              sets: ps.filter((s) => s.dayExerciseId === de.id).sort(byPos).map((s) => ({ ...setRow(s), restSec: s.restSec })),
            })),
        })),
      slots: slots.filter((s) => s.programId === p.id).sort(byPos).map((s) => ({ position: s.position, day: dk(s.programDayId) })),
      pauses: pauses.filter((x) => x.programId === p.id).map((x) => ({ date: x.date, days: x.days })),
    })),
    overrides: overrides.map((o) => ({ date: o.date, day: dk(o.programDayId) })),
    workouts: ws.map((w) => ({
      date: w.date,
      day: dk(w.programDayId),
      startedAt: iso(w.startedAt),
      finishedAt: iso(w.finishedAt),
      notes: w.notes,
      exercises: wes
        .filter((we) => we.workoutId === w.id)
        .sort(byPos)
        .map((we) => ({
          exercise: key(we.exerciseId),
          notes: we.notes,
          sets: ls.filter((s) => s.workoutExerciseId === we.id).sort(byPos).map((s) => ({ ...setRow(s), completed: s.completed })),
        })),
    })),
  }
  return c.json(file)
})

// ── restore ─────────────────────────────────────────────────────────────

app.post('/import', async (c) => {
  const f = await c.req.json<Backup>()
  if (f?.format !== FORMAT) throw new HTTPException(400, { message: 'not a ticker backup file' })
  if (f.version !== VERSION) throw new HTTPException(400, { message: `unsupported backup version ${f.version}` })
  const db = c.get('db')
  const userId = c.get('userId')
  const bad = (msg: string) => new HTTPException(400, { message: `invalid backup: ${msg}` })

  // fresh ids, assigned here so the whole restore can go in a single batch
  const next = await nextIds(c)

  // exercises: built-ins must exist here; customs are recreated
  const fedb = new Set<string>()
  const collect = (k: string) => k.startsWith('fedb:') && fedb.add(k.slice(5))
  f.hidden.forEach(collect)
  f.programs.forEach((p) => p.days.forEach((d) => d.exercises.forEach((e) => collect(e.exercise))))
  f.workouts.forEach((w) => w.exercises.forEach((e) => collect(e.exercise)))
  const found = fedb.size
    ? await inChunks([...fedb], (ids) => db.select({ id: exercises.id, sourceId: exercises.sourceId }).from(exercises).where(and(inArray(exercises.sourceId, ids), isNull(exercises.userId))))
    : []
  const exId = new Map<string, number>(found.map((e) => [`fedb:${e.sourceId}`, e.id]))
  const missing = [...fedb].filter((s) => !exId.has(`fedb:${s}`))
  if (missing.length) throw bad(`built-in exercises not in this database (seed them first): ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`)
  const exRows = f.exercises.map((e) => {
    if (!e.key?.startsWith('custom:') || exId.has(e.key)) throw bad(`exercise key ${e.key}`)
    const id = next('exercises')
    exId.set(e.key, id)
    const { key: _k, ...rest } = e
    return { ...rest, id, userId, sourceId: null }
  })
  const ex = (k: string) => {
    const id = exId.get(k)
    if (id == null) throw bad(`unknown exercise ${k}`)
    return id
  }

  const progRows: (typeof programs.$inferInsert)[] = []
  const dayRows: (typeof programDays.$inferInsert)[] = []
  const slotRows: (typeof scheduleSlots.$inferInsert)[] = []
  const pauseRows: (typeof schedulePauses.$inferInsert)[] = []
  const deRows: (typeof dayExercises.$inferInsert)[] = []
  const psRows: (typeof plannedSets.$inferInsert)[] = []
  const progId = new Map<string, number>()
  const dayId = new Map<string, number>()
  for (const p of f.programs) {
    const pid = next('programs')
    progId.set(p.key, pid)
    progRows.push({ id: pid, userId, name: p.name, description: p.description, archived: !!p.archived, scheduleKind: p.scheduleKind, scheduleAnchor: p.scheduleAnchor })
    p.days.forEach((d, i) => {
      const did = next('program_days')
      dayId.set(d.key, did)
      dayRows.push({ id: did, programId: pid, name: d.name, notes: d.notes, position: i })
      d.exercises.forEach((e, j) => {
        const deid = next('day_exercises')
        deRows.push({ id: deid, programDayId: did, exerciseId: ex(e.exercise), position: j, notes: e.notes, supersetGroup: e.supersetGroup })
        e.sets.forEach((s, k) => psRows.push({ ...setRow(s), weight: null, restSec: s.restSec, position: k, dayExerciseId: deid }))
      })
    })
  }
  const day = (k: string | null) => {
    if (k == null) return null
    const id = dayId.get(k)
    if (id == null) throw bad(`unknown day ${k}`)
    return id
  }
  for (const p of f.programs) {
    const pid = progId.get(p.key)!
    p.slots.forEach((s) => slotRows.push({ programId: pid, position: s.position, programDayId: day(s.day) }))
    p.pauses.forEach((x) => pauseRows.push({ programId: pid, date: x.date, days: x.days }))
  }
  const ovRows = f.overrides.map((o) => ({ userId, date: o.date, programDayId: day(o.day) }))

  const wRows: (typeof workouts.$inferInsert)[] = []
  const weRows: (typeof workoutExercises.$inferInsert)[] = []
  const lsRows: (typeof loggedSets.$inferInsert)[] = []
  for (const w of f.workouts) {
    const wid = next('workouts')
    const ts = (s: string | null) => (s ? new Date(s) : null)
    wRows.push({ id: wid, userId, date: w.date, programDayId: day(w.day), startedAt: ts(w.startedAt), finishedAt: ts(w.finishedAt), notes: w.notes })
    w.exercises.forEach((e, j) => {
      const weid = next('workout_exercises')
      weRows.push({ id: weid, workoutId: wid, exerciseId: ex(e.exercise), position: j, notes: e.notes })
      e.sets.forEach((s, k) => lsRows.push({ ...setRow(s), completed: !!s.completed, position: k, workoutExerciseId: weid }))
    })
  }
  const hiddenRows = [...new Set(f.hidden)].map((k) => ({ userId, exerciseId: ex(k), hidden: true }))
  const active = f.activeProgram ? (progId.get(f.activeProgram) ?? null) : null
  const s = f.settings ?? {}

  // wipe this account's data (children before parents), then insert
  const myPrograms = db.select({ id: programs.id }).from(programs).where(eq(programs.userId, userId))
  const stmts: BatchItem<'sqlite'>[] = [
    db.update(users).set({ activeProgramId: null }).where(eq(users.id, userId)),
    db.delete(workouts).where(eq(workouts.userId, userId)), // cascades to exercises + sets
    db.delete(scheduleOverrides).where(eq(scheduleOverrides.userId, userId)),
    db.delete(programs).where(inArray(programs.id, myPrograms)), // cascades to days, slots, pauses, plans
    db.delete(exerciseSettings).where(eq(exerciseSettings.userId, userId)),
    db.delete(exercises).where(eq(exercises.userId, userId)),
    ...inserts(db, exercises, exRows),
    ...inserts(db, programs, progRows),
    ...inserts(db, programDays, dayRows),
    ...inserts(db, scheduleSlots, slotRows),
    ...inserts(db, schedulePauses, pauseRows),
    ...inserts(db, dayExercises, deRows),
    ...inserts(db, plannedSets, psRows),
    ...inserts(db, scheduleOverrides, ovRows),
    ...inserts(db, workouts, wRows),
    ...inserts(db, workoutExercises, weRows),
    ...inserts(db, loggedSets, lsRows),
    ...inserts(db, exerciseSettings, hiddenRows),
    db
      .update(users)
      .set({
        activeProgramId: active,
        ...(s.units === 'kg' || s.units === 'lb' ? { units: s.units } : {}),
        ...(s.distanceUnits === 'metric' || s.distanceUnits === 'imperial' ? { distanceUnits: s.distanceUnits } : {}),
        ...(Number.isInteger(s.restSec) && s.restSec >= 15 && s.restSec <= 900 ? { restSec: s.restSec } : {}),
      })
      .where(eq(users.id, userId)),
  ]
  await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]])
  return c.json({
    ok: true,
    programs: progRows.length,
    workouts: wRows.length,
    customExercises: exRows.length,
  })
})

// ── helpers ─────────────────────────────────────────────────────────────

/** Next free id per table, counting up from the current max. */
async function nextIds(c: Ctx) {
  const db = c.get('db')
  const tables = {
    exercises,
    programs,
    program_days: programDays,
    day_exercises: dayExercises,
    workouts,
    workout_exercises: workoutExercises,
  }
  const counters: Record<string, number> = {}
  for (const [name, t] of Object.entries(tables)) {
    const [r] = await db.select({ m: max(t.id) }).from(t)
    counters[name] = r?.m ?? 0
  }
  return (table: keyof typeof tables) => ++counters[table]
}

/** Multi-row inserts, chunked to stay under D1's 100 bound parameters per statement. */
function inserts<T extends SQLiteTable>(db: ReturnType<typeof getDb>, table: T, rows: T['$inferInsert'][]) {
  if (!rows.length) return []
  const cols = Math.max(...rows.map((r) => Object.keys(r).length))
  const per = Math.max(1, Math.floor(100 / cols))
  const out = []
  for (let i = 0; i < rows.length; i += per) out.push(db.insert(table).values(rows.slice(i, i + per)))
  return out
}

/** Run a query per chunk of ids (D1 caps bound parameters per statement). */
async function inChunks<I, R>(ids: I[], q: (chunk: I[]) => Promise<R[]>) {
  const out: R[] = []
  for (let i = 0; i < ids.length; i += 90) out.push(...(await q(ids.slice(i, i + 90))))
  return out
}

export default app
