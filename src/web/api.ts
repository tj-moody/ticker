// Thin fetch wrapper + response types. Types are hand-written to keep the web
// build independent of worker-only types; keep in sync with src/worker/db/schema.ts.

export interface Exercise {
  id: number
  userId: number | null
  name: string
  category: string | null
  equipment: string | null
  mechanic: string | null
  primaryMuscles: string[]
  secondaryMuscles: string[]
  instructions: string[]
  images: string[]
  tracksWeight: boolean
  tracksReps: boolean
  tracksTime: boolean
  tracksDistance: boolean
  perSideDefault: boolean
  longDistance: boolean
  /** hidden from pickers and the library by you */
  hidden: boolean
}

export interface SetValues {
  reps: number | null
  weight: number | null
  durationSec: number | null
  distanceM: number | null
  perSide: boolean
  rpe: number | null
}

export interface PlannedSet extends SetValues {
  id: number
  position: number
  restSec: number | null
}

/** One exercise in a workout's plan. */
export interface WorkoutItem {
  id: number
  exerciseId: number
  position: number
  supersetGroup: number | null
  /** meant to improve over time; false = upkeep, never compared with last time */
  progress: boolean
  notes: string | null
  sets: PlannedSet[]
}

type ProgramRef = { id: number; name: string; active: boolean }

/** A reusable workout ("Upper A") from the library; programs schedule it. */
export interface Workout {
  id: number
  name: string
  notes: string | null
  exercises: WorkoutItem[]
  /** programs whose schedule uses it */
  programs: ProgramRef[]
}

/** GET /workouts rows */
export interface WorkoutListItem {
  id: number
  name: string
  notes: string | null
  exerciseCount: number
  programs: ProgramRef[]
}

export interface Program {
  id: number
  name: string
  description: string | null
  copiedFromId: number | null
  scheduleKind: 'weekly' | 'cycle'
  scheduleAnchor: string | null
  active: boolean
}

/** A row of the program list: the program plus its schedule, for a one-line summary. */
export interface ProgramListItem extends Program {
  slots: { position: number; workoutId: number | null }[]
}

export interface ProgramFull extends Program {
  /** one workout (or rest) per position */
  slots: { id: number; position: number; workoutId: number | null }[]
  /** the workouts the schedule uses */
  workouts: { id: number; name: string }[]
}

export interface LoggedSet extends SetValues {
  id: number
  position: number
  completed: boolean
  completedAt: string | null
}

/** One time a workout was done (or a freestyle session). */
export interface Log {
  id: number
  /** set only for an activity that isn't tracked by sets */
  name: string | null
  date: string
  workoutId: number | null
  programId: number | null
  startedAt: string | null
  finishedAt: string | null
  notes: string | null
}

/** GET /logs rows: a log plus list-summary fields */
export interface LogSummary extends Log {
  workoutName: string | null
  setsDone: number
  setsTotal: number
  exerciseCount: number
}

export interface LogFull extends Log {
  workoutName: string | null
  /** the plan's own notes, as they are now */
  workoutNotes: string | null
  exercises: {
    id: number
    exerciseId: number
    position: number
    notes: string | null
    progress: boolean
    exercise: Exercise
    sets: LoggedSet[]
    /** most recent earlier log of this exercise (completed sets) */
    previous: { date: string; sets: SetValues[] } | null
  }[]
}

/** What one active program has on a date. workoutId null = rest (only listed when changed). */
export interface ScheduledEntry {
  programId: number
  workoutId: number | null
  overridden: boolean
  pausedAt: boolean
}

export interface CalendarData {
  /** date -> one entry per active program with a workout (or a change) that day */
  scheduled: Record<string, ScheduledEntry[]>
  logs: Log[]
  /** workout id -> name */
  workouts: Record<string, string>
  /** active programs */
  programs: { id: number; name: string; scheduleKind: 'weekly' | 'cycle'; workoutIds: number[] }[]
}

export interface HistoryRow extends SetValues {
  logId: number
  date: string
  position: number
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) {
    const msg = await res.json().then((j: { error?: string }) => j.error).catch(() => res.statusText)
    throw new Error(msg || `HTTP ${res.status}`)
  }
  return res.status === 204 ? (undefined as T) : res.json()
}

export const api = {
  get: <T>(p: string) => req<T>('GET', p),
  post: <T>(p: string, b?: unknown) => req<T>('POST', p, b ?? {}),
  put: <T>(p: string, b: unknown) => req<T>('PUT', p, b),
  patch: <T>(p: string, b: unknown) => req<T>('PATCH', p, b),
  del: (p: string) => req<void>('DELETE', p),
}

export const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
