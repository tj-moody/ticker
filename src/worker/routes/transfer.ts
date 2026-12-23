// Portable program export / import.
//
// Exercises are referenced by key, not database id, so a file can move between
// databases/accounts:
//   "fedb:<sourceId>"  built-in from free-exercise-db (stable upstream id)
//   "custom:<name>"    user exercise; its full definition is embedded in `exercises`
// Schedule slots reference workouts by index into `workouts`.
// v1 files (before workouts were standalone) used `days` / slot `day`; they
// still import, each day becoming a workout.
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { exercises, programs, scheduleSlots, workouts } from '../db/schema'
import { intParam, type AppEnv } from '../env'
import { loadProgram } from './programs'
import { loadWorkout, writeItems } from './workouts'

const FORMAT = 'ticker.program'
const VERSION = 2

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

export interface ProgramFile {
  format: typeof FORMAT
  version: number
  exportedAt?: string
  exercises: Record<string, CustomExercise | { builtin: true; name: string }>
  program: {
    name: string
    description?: string | null
    schedule: { kind: 'weekly' | 'cycle'; anchor?: string | null; slots: { position: number; workout?: number | null; day?: number | null }[] }
    workouts?: FileWorkout[]
    days?: FileWorkout[] // v1
  }
}

interface FileWorkout {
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
  // workouts in schedule order
  const order = [...new Set(p.slots.flatMap((s) => (s.workoutId == null ? [] : [s.workoutId])))]
  const ws = await Promise.all(order.map((id) => loadWorkout(c, id)))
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

  const index = new Map(order.map((id, i) => [id, i]))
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
        slots: p.slots.map((s) => ({ position: s.position, workout: s.workoutId == null ? null : index.get(s.workoutId) ?? null })),
      },
      workouts: ws.map((w) => ({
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

app.post('/programs/import', async (c) => {
  const db = c.get('db')
  const userId = c.get('userId')
  const f = await c.req.json<ProgramFile>().catch(() => null)
  if (!f || f.format !== FORMAT) throw new HTTPException(400, { message: `not a ${FORMAT} file` })
  if (f.version > VERSION) throw new HTTPException(400, { message: `file version ${f.version} is newer than supported (${VERSION})` })
  const prog = f.program
  const fileWorkouts = (f.version >= 2 ? prog?.workouts : prog?.days) ?? null
  if (!prog?.name || !Array.isArray(fileWorkouts))
    throw new HTTPException(400, { message: f.version >= 2 ? 'program.name and program.workouts required' : 'program.name and program.days required' })

  // resolve exercise keys -> local ids
  const keys = [...new Set(fileWorkouts.flatMap((d) => (d.exercises ?? []).map((e) => e.exercise)))]
  const idByKey = new Map<string, number>()
  const builtinSourceIds = keys.filter((k) => k.startsWith('fedb:')).map((k) => k.slice(5))
  if (builtinSourceIds.length) {
    const rows = await db
      .select({ id: exercises.id, sourceId: exercises.sourceId })
      .from(exercises)
      .where(and(isNull(exercises.userId), inArray(exercises.sourceId, builtinSourceIds)))
    for (const r of rows) idByKey.set(`fedb:${r.sourceId}`, r.id)
  }
  const missing = keys.filter((k) => k.startsWith('fedb:') && !idByKey.has(k))
  if (missing.length) throw new HTTPException(400, { message: `unknown built-in exercises: ${missing.join(', ')}` })

  for (const key of keys.filter((k) => !k.startsWith('fedb:'))) {
    const def = f.exercises?.[key]
    if (!def || 'builtin' in def) throw new HTTPException(400, { message: `no definition for exercise ${key}` })
    // reuse an existing custom exercise with the same name, otherwise create it
    const [existing] = await db
      .select({ id: exercises.id })
      .from(exercises)
      .where(and(eq(exercises.userId, userId), eq(exercises.name, def.name), eq(exercises.archived, false)))
    if (existing) {
      idByKey.set(key, existing.id)
      continue
    }
    const [row] = await db
      .insert(exercises)
      .values({
        userId,
        name: def.name,
        category: def.category,
        equipment: def.equipment,
        mechanic: def.mechanic,
        primaryMuscles: def.primaryMuscles ?? [],
        secondaryMuscles: def.secondaryMuscles ?? [],
        instructions: def.instructions ?? [],
        tracksWeight: !!def.tracksWeight,
        tracksReps: !!def.tracksReps,
        tracksTime: !!def.tracksTime,
        tracksDistance: !!def.tracksDistance,
        perSideDefault: !!def.perSideDefault,
        longDistance: !!def.longDistance,
      })
      .returning({ id: exercises.id })
    idByKey.set(key, row.id)
  }

  const sched = prog.schedule ?? { kind: 'weekly', slots: [] }
  const [p] = await db
    .insert(programs)
    .values({
      userId,
      name: prog.name,
      description: prog.description,
      scheduleKind: sched.kind === 'cycle' ? 'cycle' : 'weekly',
      scheduleAnchor: sched.anchor ?? null,
    })
    .returning()

  // each file workout becomes a new workout in the library; a name already
  // in use gets a suffix so the two stay distinguishable
  const taken = new Set(
    (await db.select({ name: workouts.name }).from(workouts).where(and(eq(workouts.userId, userId), eq(workouts.archived, false)))).map(
      (w) => w.name,
    ),
  )
  const workoutIds: number[] = []
  for (const d of fileWorkouts) {
    let name = d.name?.trim() || 'Workout'
    if (taken.has(name)) {
      const base = `${name} (${prog.name})`
      name = base
      for (let n = 2; taken.has(name); n++) name = `${base} ${n}`
    }
    taken.add(name)
    const [w] = await db.insert(workouts).values({ userId, name, notes: d.notes ?? null }).returning({ id: workouts.id })
    workoutIds.push(w.id)
    await writeItems(
      c,
      w.id,
      (d.exercises ?? []).map((e) => ({
        exerciseId: idByKey.get(e.exercise)!,
        notes: e.notes,
        supersetGroup: e.supersetGroup,
        progress: e.progress !== false,
        sets: (e.sets ?? []).map((s) => ({
          reps: s.reps ?? null,
          durationSec: s.durationSec ?? null,
          distanceM: s.distanceM ?? null,
          perSide: !!s.perSide,
          rpe: s.rpe ?? null,
          restSec: s.restSec ?? null,
        })),
      })),
    )
  }
  // one workout per position; a later duplicate position wins
  const byPos = new Map<number, number | null>()
  for (const s of sched.slots ?? []) {
    const i = f.version >= 2 ? s.workout : s.day
    byPos.set(s.position, i == null ? null : workoutIds[i] ?? null)
  }
  const slots = [...byPos].map(([position, workoutId]) => ({ programId: p.id, position, workoutId }))
  if (slots.length) await db.insert(scheduleSlots).values(slots)

  return c.json(await loadProgram(c, p.id), 201)
})

export default app
