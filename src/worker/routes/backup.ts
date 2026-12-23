import type { BatchItem } from 'drizzle-orm/batch'
import { and, asc, eq, inArray, isNull, max } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import {
  exerciseSettings,
  exercises,
  logExercises,
  loggedSets,
  logs,
  plannedSets,
  programs,
  schedulePauses,
  scheduleOverrides,
  scheduleSlots,
  users,
  workoutExercises,
  workouts,
} from '../db/schema'
import type { AppEnv, Ctx, getDb } from '../env'
import { validRestSec } from './me'

// Full account backup: settings, custom exercises, hidden list, the workout
// library, every program (schedule, pauses, calendar changes) and all logs.
//
// Ids inside the file are only references within the file. Built-in exercises
// are referenced as `fedb:<free-exercise-db id>` so a backup restores into any
// database; custom exercises as `custom:<n>`, defined in `exercises`.
//
// Restore REPLACES all of the account's data with the file's, in one D1 batch:
// it fully succeeds or changes nothing. Version 1 files (programs made of days)
// are converted on the way in, the same way the database migration did it.

const FORMAT = 'ticker.backup'
const VERSION = 2

type Bool = boolean
interface SetRow {
  reps: number | null
  weight: number | null
  durationSec: number | null
  distanceM: number | null
  perSide: Bool
  rpe: number | null
}
type PlanItem = { exercise: string; notes: string | null; supersetGroup: number | null; progress?: Bool; sets: (SetRow & { restSec: number | null })[] }
type LogItem = { exercise: string; notes: string | null; progress?: Bool; sets: (SetRow & { completed: Bool; completedAt?: string | null })[] }
type ExerciseDef = {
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
}
type Settings = { units: 'kg' | 'lb'; distanceUnits: 'metric' | 'imperial'; restSec: number; showWeaker?: boolean }

export interface Backup {
  format: typeof FORMAT
  version: 2
  exportedAt: string
  settings: Settings
  exercises: ExerciseDef[]
  hidden: string[] // exercise keys
  workouts: { key: string; name: string; notes: string | null; archived: Bool; exercises: PlanItem[] }[]
  programs: {
    key: string
    name: string
    description: string | null
    active: Bool
    archived: Bool
    scheduleKind: 'weekly' | 'cycle'
    scheduleAnchor: string | null
    slots: { position: number; workout: string | null }[]
    pauses: { date: string; days: number }[]
    overrides: { date: string; workout: string | null }[]
  }[]
  logs: {
    date: string
    name?: string | null // activities only
    workout: string | null
    program: string | null
    startedAt: string | null
    finishedAt: string | null
    notes: string | null
    exercises: LogItem[]
  }[]
}

/** Version 1: programs owned their days; one active program; overrides per user. */
interface BackupV1 {
  format: typeof FORMAT
  version: 1
  exportedAt: string
  settings: Settings
  exercises: ExerciseDef[]
  hidden: string[]
  activeProgram: string | null
  programs: {
    key: string
    name: string
    description: string | null
    archived: Bool
    scheduleKind: 'weekly' | 'cycle'
    scheduleAnchor: string | null
    days: { key: string; name: string; notes: string | null; exercises: PlanItem[] }[]
    slots: { position: number; day: string | null }[]
    pauses: { date: string; days: number }[]
  }[]
  overrides: { date: string; day: string | null }[]
  workouts: { date: string; day: string | null; startedAt: string | null; finishedAt: string | null; notes: string | null; exercises: LogItem[] }[]
}

/** v1 -> v2: each day becomes a workout (same key), as migration 0007 does. */
function fromV1(f: BackupV1): Backup {
  const dayProgram = new Map<string, string>()
  for (const p of f.programs) for (const d of p.days) dayProgram.set(d.key, p.key)
  // names that clash across a user's live programs get the program name appended
  const count = new Map<string, number>()
  for (const p of f.programs) if (!p.archived) for (const d of p.days) count.set(d.name, (count.get(d.name) ?? 0) + 1)
  const programFor = (day: string | null) => (day == null ? f.activeProgram : (dayProgram.get(day) ?? null))
  return {
    format: FORMAT,
    version: 2,
    exportedAt: f.exportedAt,
    settings: f.settings,
    exercises: f.exercises,
    hidden: f.hidden,
    workouts: f.programs.flatMap((p) =>
      p.days.map((d) => ({
        key: d.key,
        name: (count.get(d.name) ?? 0) > 1 ? `${d.name} (${p.name})` : d.name,
        notes: d.notes,
        archived: p.archived,
        exercises: d.exercises,
      })),
    ),
    programs: f.programs.map((p) => ({
      key: p.key,
      name: p.name,
      description: p.description,
      active: p.key === f.activeProgram,
      archived: p.archived,
      scheduleKind: p.scheduleKind,
      scheduleAnchor: p.scheduleAnchor,
      slots: p.slots.map((s) => ({ position: s.position, workout: s.day })),
      pauses: p.pauses,
      overrides: f.overrides.filter((o) => programFor(o.day) === p.key).map((o) => ({ date: o.date, workout: o.day })),
    })),
    logs: f.workouts.map((w) => ({
      date: w.date,
      workout: w.day,
      program: w.day == null ? null : (dayProgram.get(w.day) ?? null),
      startedAt: w.startedAt,
      finishedAt: w.finishedAt,
      notes: w.notes,
      exercises: w.exercises,
    })),
  }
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
  const slots = pIds.length ? await inChunks(pIds, (ids) => db.select().from(scheduleSlots).where(inArray(scheduleSlots.programId, ids))) : []
  const pauses = pIds.length ? await inChunks(pIds, (ids) => db.select().from(schedulePauses).where(inArray(schedulePauses.programId, ids))) : []
  const overrides = pIds.length ? await inChunks(pIds, (ids) => db.select().from(scheduleOverrides).where(inArray(scheduleOverrides.programId, ids))) : []
  const wks = await db.select().from(workouts).where(eq(workouts.userId, userId)).orderBy(asc(workouts.id))
  const wes = wks.length ? await inChunks(wks.map((w) => w.id), (ids) => db.select().from(workoutExercises).where(inArray(workoutExercises.workoutId, ids))) : []
  const ps = wes.length ? await inChunks(wes.map((d) => d.id), (ids) => db.select().from(plannedSets).where(inArray(plannedSets.workoutExerciseId, ids))) : []
  const lgs = await db.select().from(logs).where(eq(logs.userId, userId)).orderBy(asc(logs.date), asc(logs.id))
  const les = lgs.length ? await inChunks(lgs.map((w) => w.id), (ids) => db.select().from(logExercises).where(inArray(logExercises.logId, ids))) : []
  const ls = les.length ? await inChunks(les.map((w) => w.id), (ids) => db.select().from(loggedSets).where(inArray(loggedSets.logExerciseId, ids))) : []
  const hidden = await db.select().from(exerciseSettings).where(and(eq(exerciseSettings.userId, userId), eq(exerciseSettings.hidden, true)))

  // every exercise the backup mentions, plus all of the user's own (deleted ones too, if something uses them)
  const usedIds = new Set([...wes.map((d) => d.exerciseId), ...les.map((w) => w.exerciseId), ...hidden.map((h) => h.exerciseId)])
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
  const wKey = new Map(wks.map((w, i) => [w.id, `w${i + 1}`]))
  const wk = (id: number | null) => (id == null ? null : (wKey.get(id) ?? null))
  const pk = (id: number | null) => (id == null ? null : (progKey.get(id) ?? null))

  const file: Backup = {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    settings: { units: me.units, distanceUnits: me.distanceUnits, restSec: me.restSec, showWeaker: me.showWeaker },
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
    workouts: wks.map((w) => ({
      key: wKey.get(w.id)!,
      name: w.name,
      notes: w.notes,
      archived: w.archived,
      exercises: wes
        .filter((we) => we.workoutId === w.id)
        .sort(byPos)
        .map((we) => ({
          exercise: key(we.exerciseId),
          notes: we.notes,
          supersetGroup: we.supersetGroup,
          progress: we.progress,
          sets: ps.filter((s) => s.workoutExerciseId === we.id).sort(byPos).map((s) => ({ ...setRow(s), restSec: s.restSec })),
        })),
    })),
    programs: progs.map((p) => ({
      key: progKey.get(p.id)!,
      name: p.name,
      description: p.description,
      active: p.active,
      archived: p.archived,
      scheduleKind: p.scheduleKind,
      scheduleAnchor: p.scheduleAnchor,
      slots: slots.filter((s) => s.programId === p.id).sort(byPos).map((s) => ({ position: s.position, workout: wk(s.workoutId) })),
      pauses: pauses.filter((x) => x.programId === p.id).map((x) => ({ date: x.date, days: x.days })),
      overrides: overrides.filter((o) => o.programId === p.id).map((o) => ({ date: o.date, workout: wk(o.workoutId) })),
    })),
    logs: lgs.map((l) => ({
      date: l.date,
      name: l.name,
      workout: wk(l.workoutId),
      program: pk(l.programId),
      startedAt: iso(l.startedAt),
      finishedAt: iso(l.finishedAt),
      notes: l.notes,
      exercises: les
        .filter((le) => le.logId === l.id)
        .sort(byPos)
        .map((le) => ({
          exercise: key(le.exerciseId),
          notes: le.notes,
          progress: le.progress,
          sets: ls.filter((s) => s.logExerciseId === le.id).sort(byPos).map((s) => ({ ...setRow(s), completed: s.completed, completedAt: iso(s.completedAt) })),
        })),
    })),
  }
  return c.json(file)
})

// ── restore ─────────────────────────────────────────────────────────────

app.post('/import', async (c) => {
  const raw = await c.req.json<Backup | BackupV1>().catch(() => null)
  if (raw?.format !== FORMAT) throw new HTTPException(400, { message: 'not a ticker backup file' })
  if (raw.version !== 1 && raw.version !== VERSION) throw new HTTPException(400, { message: `unsupported backup version ${(raw as { version: unknown }).version}` })
  const f = raw.version === 1 ? fromV1(raw) : raw
  const db = c.get('db')
  const userId = c.get('userId')
  const bad = (msg: string) => new HTTPException(400, { message: `invalid backup: ${msg}` })

  // fresh ids, assigned here so the whole restore can go in a single batch
  const next = await nextIds(c)

  // exercises: built-ins must exist here; customs are recreated
  const fedb = new Set<string>()
  const collect = (k: string) => k.startsWith('fedb:') && fedb.add(k.slice(5))
  f.hidden.forEach(collect)
  f.workouts.forEach((w) => w.exercises.forEach((e) => collect(e.exercise)))
  f.logs.forEach((l) => l.exercises.forEach((e) => collect(e.exercise)))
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

  // workout library
  const wRows: (typeof workouts.$inferInsert)[] = []
  const weRows: (typeof workoutExercises.$inferInsert)[] = []
  const psRows: (typeof plannedSets.$inferInsert)[] = []
  const wId = new Map<string, number>()
  for (const w of f.workouts) {
    if (wId.has(w.key)) throw bad(`duplicate workout key ${w.key}`)
    const id = next('workouts')
    wId.set(w.key, id)
    wRows.push({ id, userId, name: w.name, notes: w.notes, archived: !!w.archived })
    w.exercises.forEach((e, j) => {
      const weid = next('workout_exercises')
      weRows.push({ id: weid, workoutId: id, exerciseId: ex(e.exercise), position: j, notes: e.notes, supersetGroup: e.supersetGroup, progress: e.progress !== false })
      e.sets.forEach((s, k) => psRows.push({ ...setRow(s), weight: null, restSec: s.restSec, position: k, workoutExerciseId: weid }))
    })
  }
  const workout = (k: string | null) => {
    if (k == null) return null
    const id = wId.get(k)
    if (id == null) throw bad(`unknown workout ${k}`)
    return id
  }

  // programs and their schedules
  const progRows: (typeof programs.$inferInsert)[] = []
  const slotRows: (typeof scheduleSlots.$inferInsert)[] = []
  const pauseRows: (typeof schedulePauses.$inferInsert)[] = []
  const ovRows: (typeof scheduleOverrides.$inferInsert)[] = []
  const progId = new Map<string, number>()
  for (const p of f.programs) {
    const pid = next('programs')
    progId.set(p.key, pid)
    progRows.push({
      id: pid,
      userId,
      name: p.name,
      description: p.description,
      active: !!p.active && !p.archived,
      archived: !!p.archived,
      scheduleKind: p.scheduleKind,
      scheduleAnchor: p.scheduleAnchor,
    })
    const positions = new Set<number>()
    for (const s of p.slots) {
      if (positions.has(s.position)) continue // one workout per position
      positions.add(s.position)
      slotRows.push({ programId: pid, position: s.position, workoutId: workout(s.workout) })
    }
    p.pauses.forEach((x) => pauseRows.push({ programId: pid, date: x.date, days: x.days }))
    p.overrides.forEach((o) => ovRows.push({ programId: pid, date: o.date, workoutId: workout(o.workout) }))
  }

  // logs
  const lRows: (typeof logs.$inferInsert)[] = []
  const leRows: (typeof logExercises.$inferInsert)[] = []
  const lsRows: (typeof loggedSets.$inferInsert)[] = []
  const ts = (s: string | null) => (s ? new Date(s) : null)
  for (const l of f.logs) {
    const lid = next('logs')
    const program = l.program == null ? null : (progId.get(l.program) ?? null)
    lRows.push({ id: lid, userId, date: l.date, name: l.name ?? null, workoutId: workout(l.workout), programId: program, startedAt: ts(l.startedAt), finishedAt: ts(l.finishedAt), notes: l.notes })
    l.exercises.forEach((e, j) => {
      const leid = next('log_exercises')
      leRows.push({ id: leid, logId: lid, exerciseId: ex(e.exercise), position: j, notes: e.notes, progress: e.progress !== false })
      e.sets.forEach((s, k) => lsRows.push({ ...setRow(s), completed: !!s.completed, completedAt: ts(s.completedAt ?? null), position: k, logExerciseId: leid }))
    })
  }
  const hiddenRows = [...new Set(f.hidden)].map((k) => ({ userId, exerciseId: ex(k), hidden: true }))
  const s = f.settings ?? {}

  // wipe this account's data (children before parents), then insert
  const stmts: BatchItem<'sqlite'>[] = [
    db.delete(logs).where(eq(logs.userId, userId)), // cascades to log exercises + sets
    db.delete(programs).where(eq(programs.userId, userId)), // cascades to slots, pauses, overrides
    db.delete(workouts).where(eq(workouts.userId, userId)), // cascades to plan exercises + sets
    db.delete(exerciseSettings).where(eq(exerciseSettings.userId, userId)),
    db.delete(exercises).where(eq(exercises.userId, userId)),
    ...inserts(db, exercises, exRows),
    ...inserts(db, workouts, wRows),
    ...inserts(db, workoutExercises, weRows),
    ...inserts(db, plannedSets, psRows),
    ...inserts(db, programs, progRows),
    ...inserts(db, scheduleSlots, slotRows),
    ...inserts(db, schedulePauses, pauseRows),
    ...inserts(db, scheduleOverrides, ovRows),
    ...inserts(db, logs, lRows),
    ...inserts(db, logExercises, leRows),
    ...inserts(db, loggedSets, lsRows),
    ...inserts(db, exerciseSettings, hiddenRows),
    db
      .update(users)
      .set({
        ...(s.units === 'kg' || s.units === 'lb' ? { units: s.units } : {}),
        ...(s.distanceUnits === 'metric' || s.distanceUnits === 'imperial' ? { distanceUnits: s.distanceUnits } : {}),
        ...(validRestSec(s.restSec) ? { restSec: s.restSec } : {}),
        ...(typeof s.showWeaker === 'boolean' ? { showWeaker: s.showWeaker } : {}),
      })
      .where(eq(users.id, userId)),
  ]
  await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]])
  return c.json({
    ok: true,
    workouts: wRows.length,
    programs: progRows.length,
    logs: lRows.length,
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
    workouts,
    workout_exercises: workoutExercises,
    logs,
    log_exercises: logExercises,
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
