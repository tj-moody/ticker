// Pure date -> workouts resolution for one program, shared by worker and web.

export type ScheduleKind = 'weekly' | 'cycle'

/** The workouts at one position, in the order they're done. Empty = rest. */
export interface Slot {
  position: number
  workoutIds: number[]
}

export interface Schedule {
  kind: ScheduleKind
  anchor: string | null // YYYY-MM-DD, required for cycle
  slots: Slot[] // one per position
  /** cycle only: rest days inserted at `date`; later dates shift by `days` */
  pauses?: { date: string; days: number }[]
}

export type Overrides = Map<string, number[]> // date -> workouts that day instead (empty = rest), for one program

/** Database rows (one per workout, already in order; no workout = rest) -> one slot per position. */
export function toSlots(rows: { position: number; workoutId: number | null }[]): Slot[] {
  const out = new Map<number, number[]>()
  for (const r of rows) {
    const list = out.get(r.position) ?? []
    if (r.workoutId != null) list.push(r.workoutId)
    out.set(r.position, list)
  }
  return [...out].map(([position, workoutIds]) => ({ position, workoutIds }))
}

/** The reverse: a row per workout, or one row with none for rest. */
export const toRows = (workoutIds: number[]): { sort: number; workoutId: number | null }[] =>
  workoutIds.length ? workoutIds.map((workoutId, sort) => ({ sort, workoutId })) : [{ sort: 0, workoutId: null }]

const DAY_MS = 86_400_000

export function parseDate(d: string): number {
  const [y, m, day] = d.split('-').map(Number)
  return Date.UTC(y, m - 1, day)
}

export function formatDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

export function addDays(d: string, n: number): string {
  return formatDate(parseDate(d) + n * DAY_MS)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseDate(b) - parseDate(a)) / DAY_MS)
}

/** The workouts a program schedules on a date, in order; empty for rest. */
export function scheduledOn(date: string, s: Schedule, overrides?: Overrides): number[] {
  if (overrides?.has(date)) return overrides.get(date)!
  let pos: number
  if (s.kind === 'weekly') {
    pos = new Date(parseDate(date)).getUTCDay()
  } else {
    const len = s.slots.reduce((m, x) => Math.max(m, x.position + 1), 0)
    if (!len || !s.anchor) return []
    let offset = 0
    for (const p of s.pauses ?? []) {
      const into = daysBetween(p.date, date)
      if (into < 0) continue // pause is after this date: no effect
      if (into < p.days) return [] // inside an inserted rest
      offset += p.days
    }
    const n = daysBetween(s.anchor, date) - offset
    pos = ((n % len) + len) % len
  }
  return s.slots.find((x) => x.position === pos)?.workoutIds ?? []
}

/** Resolve every date in [from, to] inclusive. */
export function resolveRange(from: string, to: string, s: Schedule, overrides?: Overrides) {
  const out: { date: string; workoutIds: number[] }[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) {
    out.push({ date: d, workoutIds: scheduledOn(d, s, overrides) })
  }
  return out
}
