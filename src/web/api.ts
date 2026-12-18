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

export interface DayExercise {
  id: number
  exerciseId: number
  position: number
  supersetGroup: number | null
  notes: string | null
  sets: PlannedSet[]
}

export interface ProgramDay {
  id: number
  programId: number
  name: string
  position: number
  notes: string | null
  exercises: DayExercise[]
}

export interface Program {
  id: number
  name: string
  description: string | null
  copiedFromId: number | null
  scheduleKind: 'weekly' | 'cycle'
  scheduleAnchor: string | null
  active?: boolean
}

export interface ProgramFull extends Program {
  days: ProgramDay[]
  slots: { id: number; position: number; programDayId: number | null }[]
}

export interface LoggedSet extends SetValues {
  id: number
  position: number
  completed: boolean
}

export interface Workout {
  id: number
  date: string
  programDayId: number | null
  startedAt: string | null
  finishedAt: string | null
  notes: string | null
}

/** GET /workouts rows: a workout plus list-summary fields */
export interface WorkoutSummary extends Workout {
  dayName: string | null
  setsDone: number
  setsTotal: number
  exerciseCount: number
}

export interface WorkoutFull extends Workout {
  exercises: {
    id: number
    exerciseId: number
    position: number
    notes: string | null
    exercise: Exercise
    sets: LoggedSet[]
    /** most recent earlier session of this exercise (completed sets) */
    previous: { date: string; sets: SetValues[] } | null
  }[]
}

export interface CalendarData {
  scheduled: { date: string; programDayIds: number[]; overridden: boolean; pausedAt: boolean }[]
  workouts: Workout[]
  days: Record<string, string>
  activeProgram: {
    id: number
    name: string
    scheduleKind: 'weekly' | 'cycle'
    days: { id: number; name: string }[]
  } | null
}

export interface HistoryRow extends SetValues {
  workoutId: number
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
