// Portable program export / import, and import of workout library files.
//
// Exercises are referenced by key, not database id, so a file can move between
// databases/accounts:
//   "fedb:<sourceId>"  built-in from free-exercise-db (stable upstream id)
//   "custom:<name>"    user exercise; its full definition is embedded in `exercises`
//
// Workouts have a stable id too (`workouts.key`). Importing one whose id is
// already in the library updates that workout in place, so every program that
// schedules it stays on the same one. Two kinds of file carry them:
//   ticker.workouts    a library of workouts, no schedule
//   ticker.program v3  a schedule; each slot lists workout ids, which can be
//                      defined in the same file or already be in the library
//
// Older program files still import, each of their workouts as a new one: v2
// slots point at `workouts` by index, v1 (before workouts were standalone)
// used `days` / slot `day`.
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { Slot } from '../../shared/schedule'
import { inChunks, inserts, nextIds } from '../db/bulk'
import { exercises, plannedSets, programs, scheduleSlots, workoutExercises, workouts } from '../db/schema'
import { intParam, type AppEnv, type Ctx } from '../env'
import { loadProgram, slotRows } from './programs'
import { loadWorkout } from './workouts'

const FORMAT = 'ticker.program'
const VERSION = 3
const LIBRARY_FORMAT = 'ticker.workouts'
const LIBRARY_VERSION = 1

interface ExportSet {
  reps?: number
  weight?: number
  durationSec?: number
  distanceM?: number
  perSide?: boolean
  rpe?: number
  restSec?: number
}

interface CustomExercise {
  name: string
  category?: string | null
  equipment?: string | null
  mechanic?: string | null
  primaryMuscles?: string[]
  secondaryMuscles?: string[]
  instructions?: string[]
  tracksWeight: boolean
  tracksReps: boolean
  tracksTime: boolean
  tracksDistance: boolean
  perSideDefault: boolean
  longDistance?: boolean // km/mi rather than m/yd
}

type ExerciseDefs = Record<string, CustomExercise | { builtin: true; name: string }>

interface FileSlot {
  position: number
  workouts?: string[] | null // workout ids, in the order they're done
  workout?: number | null // v2: index into `workouts`
  day?: number | null // v1: index into `days`
}

/** A workout library: no schedule, just workouts for programs to refer to. */
export interface LibraryFile {
  format: typeof LIBRARY_FORMAT
  version: number
  exercises?: ExerciseDefs
  workouts: FileWorkout[]
}

export interface ProgramFile {
  format: typeof FORMAT
  version: number
  exportedAt?: string
  exercises: ExerciseDefs
  program: {
    name: string
    description?: string | null
    schedule: { kind: 'weekly' | 'cycle'; anchor?: string | null; slots: FileSlot[] }
    workouts?: FileWorkout[] // optional from v3
    days?: FileWorkout[] // v1
  }
}

interface FileWorkout {
  id?: string // stable id; required in libraries and v3 programs
  name: string
  notes?: string | null
  exercises: { exercise: string; notes?: string | null; supersetGroup?: number | null; progress?: boolean; sets: ExportSet[] }[]
}

// drop nulls / false so files stay readable
const compactSet = (s: Record<string, unknown>): ExportSet => {
  const out: Record<string, unknown> = {}
  for (const k of ['reps', 'durationSec', 'distanceM', 'perSide', 'rpe', 'restSec'])
    if (s[k] != null && s[k] !== false) out[k] = s[k]
  return out as ExportSet
}

const app = new Hono<AppEnv>()

app.get('/programs/:id/export', async (c) => {
  const db = c.get('db')
  const p = await loadProgram(c, intParam(c, 'id'))
  const ws = await Promise.all(p.workouts.map((w) => loadWorkout(c, w.id))) // in schedule order
  // A workout made in the app gets its id the first time it's exported, and
  // keeps it. The random part keeps it from matching someone else's "upper-a".
  const fileId = new Map<number, string>()
  for (const w of ws) {
    const key = w.key ?? `${w.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workout'}-${crypto.randomUUID().slice(0, 6)}`
    if (!w.key) await db.update(workouts).set({ key }).where(eq(workouts.id, w.id))
    fileId.set(w.id, key)
  }
  const exIds = [...new Set(ws.flatMap((w) => w.exercises.map((e) => e.exerciseId)))]
  const exRows = exIds.length ? await db.select().from(exercises).where(inArray(exercises.id, exIds)) : []

  const keyById = new Map<number, string>()
  const defs: ProgramFile['exercises'] = {}
  for (const e of exRows) {
    if (e.userId == null && e.sourceId) {
      const key = `fedb:${e.sourceId}`
      keyById.set(e.id, key)
      defs[key] = { builtin: true, name: e.name } // name is informational only
    } else {
      let key = `custom:${e.name}`
      for (let n = 2; defs[key]; n++) key = `custom:${e.name} (${n})`
      keyById.set(e.id, key)
      defs[key] = {
        name: e.name,
        category: e.category,
        equipment: e.equipment,
        mechanic: e.mechanic,
        primaryMuscles: e.primaryMuscles,
        secondaryMuscles: e.secondaryMuscles,
        instructions: e.instructions,
        tracksWeight: e.tracksWeight,
        tracksReps: e.tracksReps,
        tracksTime: e.tracksTime,
        tracksDistance: e.tracksDistance,
        perSideDefault: e.perSideDefault,
        ...(e.longDistance && { longDistance: true }),
      }
    }
  }

  const file: ProgramFile = {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    exercises: defs,
    program: {
      name: p.name,
      description: p.description,
      schedule: {
        kind: p.scheduleKind,
        anchor: p.scheduleAnchor,
        slots: p.slots.map((s) => ({ position: s.position, workouts: s.workoutIds.map((id) => fileId.get(id)!) })),
      },
      workouts: ws.map((w) => ({
        id: fileId.get(w.id)!,
        name: w.name,
        notes: w.notes,
        exercises: w.exercises.map((e) => ({
          exercise: keyById.get(e.exerciseId)!,
          notes: e.notes,
          supersetGroup: e.supersetGroup,
          ...(!e.progress && { progress: false }), // on unless the file says otherwise
          sets: e.sets.map(compactSet),
        })),
      })),
    },
  }
  return c.json(file)
})

const bad = (message: string) => new HTTPException(400, { message })

/** Workouts with ids: check them before anything is replaced, since an update drops the old plan. */
function checkWorkouts(list: FileWorkout[]) {
  const seen = new Set<string>()
  for (const [i, w] of list.entries()) {
    if (typeof w?.id !== 'string' || !w.id || w.id !== w.id.trim()) throw bad(`workout ${i + 1}${w?.name ? ` (${w.name})` : ''} needs an "id", e.g. "gym-a"`)
    if (seen.has(w.id)) throw bad(`two workouts have the id ${w.id}`)
    seen.add(w.id)
    if (typeof w.name !== 'string' || !w.name.trim()) throw bad(`workout ${w.id} needs a name`)
    if (!Array.isArray(w.exercises)) throw bad(`workout ${w.id} needs a list of exercises`)
    for (const e of w.exercises) {
      if (typeof e?.exercise !== 'string') throw bad(`an exercise in ${w.id} has no "exercise" key`)
      if (e.sets != null && !Array.isArray(e.sets)) throw bad(`${w.id}, ${e.exercise}: sets must be a list`)
      for (const s of e.sets ?? [])
        for (const k of ['reps', 'durationSec', 'distanceM', 'rpe', 'restSec'] as const)
          if (s[k] != null && typeof s[k] !== 'number') throw bad(`${w.id}, ${e.exercise}: ${k} must be a number`)
    }
  }
}

type NextId = Awaited<ReturnType<typeof nextIds>>

/** Exercise keys -> local ids, plus the custom exercises that have to be created for them. */
async function resolveExercises(c: Ctx, next: NextId, defs: ExerciseDefs | undefined, list: FileWorkout[]) {
  const db = c.get('db')
  const userId = c.get('userId')
  const keys = [...new Set(list.flatMap((w) => (w.exercises ?? []).map((e) => e.exercise)))]
  const idByKey = new Map<string, number>()
  const builtins = await inChunks(
    keys.filter((k) => k.startsWith('fedb:')).map((k) => k.slice(5)),
    (ids) => db.select({ id: exercises.id, sourceId: exercises.sourceId }).from(exercises).where(and(isNull(exercises.userId), inArray(exercises.sourceId, ids))),
  )
  for (const r of builtins) idByKey.set(`fedb:${r.sourceId}`, r.id)
  const missing = keys.filter((k) => k.startsWith('fedb:') && !idByKey.has(k))
  if (missing.length) throw bad(`unknown built-in exercises: ${missing.join(', ')}`)

  // reuse a custom exercise with the same name, otherwise create it
  const own = await db.select({ id: exercises.id, name: exercises.name }).from(exercises).where(and(eq(exercises.userId, userId), eq(exercises.archived, false)))
  const idByName = new Map(own.reverse().map((e) => [e.name, e.id]))
  const rows: (typeof exercises.$inferInsert)[] = []
  for (const key of keys.filter((k) => !k.startsWith('fedb:'))) {
    const def = defs?.[key]
    if (!def || 'builtin' in def) throw bad(`no definition for exercise ${key}`)
    if (!def.name) throw bad(`exercise ${key} needs a name`)
    let id = idByName.get(def.name)
    if (id == null) {
      id = next('exercises')
      idByName.set(def.name, id)
      rows.push({
        id,
        userId,
        name: def.name,
        category: def.category ?? null,
        equipment: def.equipment ?? null,
        mechanic: def.mechanic ?? null,
        primaryMuscles: def.primaryMuscles ?? [],
        secondaryMuscles: def.secondaryMuscles ?? [],
        instructions: def.instructions ?? [],
        tracksWeight: !!def.tracksWeight,
        tracksReps: !!def.tracksReps,
        tracksTime: !!def.tracksTime,
        tracksDistance: !!def.tracksDistance,
        perSideDefault: !!def.perSideDefault,
        longDistance: !!def.longDistance,
        archived: false,
      })
    }
    idByKey.set(key, id)
  }
  return { idByKey, stmts: inserts(db, exercises, rows) as BatchItem<'sqlite'>[] }
}

/**
 * The writes that put a file's workouts in the library, and each one's local
 * id (same order as `list`). One with an id that's already there replaces that
 * workout's notes and exercises; its name stays as it is in the app. Without
 * ids (`oldProgram`: v1/v2 files) every one is new, and a name already in use
 * gets the program's name appended.
 */
async function saveWorkouts(c: Ctx, next: NextId, defs: ExerciseDefs | undefined, list: FileWorkout[], oldProgram?: string) {
  const db = c.get('db')
  const userId = c.get('userId')
  const { idByKey, stmts } = await resolveExercises(c, next, defs, list)
  const mine = await db.select({ id: workouts.id, key: workouts.key, name: workouts.name, archived: workouts.archived }).from(workouts).where(eq(workouts.userId, userId))
  const byKey = new Map(mine.flatMap((w) => (w.key == null ? [] : [[w.key, w] as const])))
  const taken = new Set(mine.filter((w) => !w.archived).map((w) => w.name))

  const ids: number[] = []
  const added: string[] = []
  const updated: string[] = []
  const rows: (typeof workouts.$inferInsert)[] = []
  const items: (typeof workoutExercises.$inferInsert)[] = []
  const sets: (typeof plannedSets.$inferInsert)[] = []
  for (const w of list) {
    const existing = oldProgram == null ? byKey.get(w.id!) : undefined
    let id: number
    if (existing) {
      id = existing.id
      updated.push(existing.name)
      stmts.push(
        db.update(workouts).set({ notes: w.notes ?? null, archived: false }).where(eq(workouts.id, id)), // back in the library if it was deleted
        db.delete(workoutExercises).where(eq(workoutExercises.workoutId, id)), // cascades to planned sets
      )
    } else {
      id = next('workouts')
      let name = w.name?.trim() || 'Workout'
      if (oldProgram != null && taken.has(name)) {
        const base = `${name} (${oldProgram})`
        name = base
        for (let n = 2; taken.has(name); n++) name = `${base} ${n}`
      }
      taken.add(name)
      added.push(name)
      rows.push({ id, userId, key: oldProgram == null ? w.id : null, name, notes: w.notes ?? null, archived: false })
    }
    ids.push(id)
    for (const [position, e] of (w.exercises ?? []).entries()) {
      const itemId = next('workout_exercises')
      items.push({ id: itemId, workoutId: id, exerciseId: idByKey.get(e.exercise)!, position, notes: e.notes ?? null, supersetGroup: e.supersetGroup ?? null, progress: e.progress !== false })
      for (const [j, s] of (e.sets ?? []).entries())
        sets.push({
          workoutExerciseId: itemId,
          position: j,
          reps: s.reps ?? null,
          weight: null, // plans never carry weight
          durationSec: s.durationSec ?? null,
          distanceM: s.distanceM ?? null,
          perSide: !!s.perSide,
          rpe: s.rpe ?? null,
          restSec: s.restSec ?? null,
        })
    }
  }
  stmts.push(...inserts(db, workouts, rows), ...inserts(db, workoutExercises, items), ...inserts(db, plannedSets, sets))
  return { ids, added, updated, stmts }
}

/** v3 slots: ids -> workouts, first the file's own, then the library. */
async function resolveSlots(c: Ctx, slots: FileSlot[], weekly: boolean, inFile: Map<string, number>): Promise<Slot[]> {
  const library = await c
    .get('db')
    .select({ id: workouts.id, key: workouts.key })
    .from(workouts)
    .where(and(eq(workouts.userId, c.get('userId')), eq(workouts.archived, false), isNotNull(workouts.key)))
  const byKey = new Map([...library.map((w) => [w.key!, w.id] as const), ...inFile])
  const seen = new Set<number>()
  const missing = new Set<string>()
  const out = slots.map((s) => {
    const at = `schedule position ${s.position}`
    if (!Number.isInteger(s.position) || s.position < 0 || (weekly && s.position > 6)) throw bad(`${at}: must be ${weekly ? '0 (Sunday) to 6' : '0 or more'}`)
    if (seen.has(s.position)) throw bad(`${at} is listed twice; put all of its workouts in one slot`)
    seen.add(s.position)
    if (s.workout !== undefined || (s.workouts != null && !Array.isArray(s.workouts))) throw bad(`${at}: version 3 takes "workouts", a list of workout ids`)
    const keys = s.workouts ?? []
    if (new Set(keys).size !== keys.length) throw bad(`${at} has the same workout twice`)
    return {
      position: s.position,
      workoutIds: keys.flatMap((k) => {
        const id = byKey.get(k)
        if (id == null) missing.add(String(k))
        return id ?? []
      }),
    }
  })
  if (missing.size) throw bad(`unknown workouts: ${[...missing].join(', ')}`)
  return out
}

/** v1/v2 slots: indexes into the file's workouts. One per position; a later duplicate wins. */
function indexedSlots(slots: FileSlot[], version: number, ids: number[]): Slot[] {
  const byPos = new Map<number, number[]>()
  for (const s of slots) {
    const i = version >= 2 ? s.workout : s.day
    const id = i == null ? undefined : ids[i]
    byPos.set(s.position, id == null ? [] : [id])
  }
  return [...byPos].map(([position, workoutIds]) => ({ position, workoutIds }))
}

// Each import is checked in full, then written in one batch: it all goes in or nothing changes.

app.post('/programs/import', async (c) => {
  const db = c.get('db')
  const f = await c.req.json<ProgramFile>().catch(() => null)
  if (!f || f.format !== FORMAT) throw bad(`not a ${FORMAT} file`)
  if (f.version > VERSION) throw bad(`file version ${f.version} is newer than supported (${VERSION})`)
  const v3 = f.version >= 3
  const prog = f.program
  const list = v3 ? (prog?.workouts ?? []) : f.version >= 2 ? prog?.workouts : prog?.days
  if (!prog?.name || !Array.isArray(list))
    throw bad(v3 ? 'program.name required, and program.workouts must be a list' : f.version >= 2 ? 'program.name and program.workouts required' : 'program.name and program.days required')
  if (v3) checkWorkouts(list)
  const next = await nextIds(c)
  const saved = await saveWorkouts(c, next, f.exercises, list, v3 ? undefined : prog.name)

  const kind = prog.schedule?.kind === 'cycle' ? 'cycle' : 'weekly'
  const fileSlots = prog.schedule?.slots ?? []
  const slots = v3
    ? await resolveSlots(c, fileSlots, kind === 'weekly', new Map(list.map((w, i) => [w.id!, saved.ids[i]])))
    : indexedSlots(fileSlots, f.version, saved.ids)

  const id = next('programs')
  const program = db.insert(programs).values({
    id,
    userId: c.get('userId'),
    name: prog.name,
    description: prog.description,
    scheduleKind: kind,
    scheduleAnchor: prog.schedule?.anchor ?? null,
  })
  await db.batch([program, ...saved.stmts, ...inserts(db, scheduleSlots, slotRows(id, slots))])
  return c.json(await loadProgram(c, id), 201)
})

app.post('/workouts/import', async (c) => {
  const f = await c.req.json<LibraryFile>().catch(() => null)
  if (!f || f.format !== LIBRARY_FORMAT) throw bad(`not a ${LIBRARY_FORMAT} file`)
  if (f.version > LIBRARY_VERSION) throw bad(`file version ${f.version} is newer than supported (${LIBRARY_VERSION})`)
  if (!Array.isArray(f.workouts) || !f.workouts.length) throw bad('no workouts in the file')
  checkWorkouts(f.workouts)
  const { added, updated, stmts } = await saveWorkouts(c, await nextIds(c), f.exercises, f.workouts)
  await c.get('db').batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]])
  return c.json({ added, updated }, 201)
})

export default app
