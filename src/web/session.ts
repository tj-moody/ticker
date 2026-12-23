import type { Exercise, LogFull, LoggedSet, SetValues } from './api'
import { toDisplay, type Unit } from './units'

// Reading a session: set text, and how each set compares with last time.

export type LogEntry = LogFull['exercises'][number]

export const fmt = (n: number) => String(+n.toFixed(2))

/** One set without its weight: "8", "20 s", "6×20 m". */
export function amount(s: SetValues, dist: Unit) {
  const parts: string[] = []
  if (s.reps != null) parts.push(fmt(s.reps))
  if (s.distanceM != null) parts.push(`${toDisplay(s.distanceM, dist)} ${dist.label}`)
  if (s.durationSec != null) parts.push(`${fmt(s.durationSec)} s`)
  return parts.join('×')
}

/** One set in full: "5 × 185 lb", "10 reps", "20 s". */
export function setText(s: SetValues, wu: Unit, dist: Unit) {
  const a = amount(s, dist)
  if (s.weight) return a ? `${a} × ${toDisplay(s.weight, wu)} ${wu.label}` : `${toDisplay(s.weight, wu)} ${wu.label}`
  if (!a) return 'Empty'
  return s.reps != null && s.distanceM == null && s.durationSec == null ? `${a} rep${s.reps === 1 ? '' : 's'}` : a
}

// ── compared with last time ─────────────────────────────────────────────

export type Trend = 'up' | 'same' | 'down' | 'new'

/** One number per set to compare by: estimated 1RM (Epley) when there's weight, else distance, time or reps. */
function score(s: SetValues, weighted: boolean) {
  const reps = s.reps ?? 1
  if (weighted) return (s.weight ?? 0) * (reps <= 1 ? reps : 1 + reps / 30)
  if (s.distanceM != null) return s.distanceM * reps
  if (s.durationSec != null) return s.durationSec * reps
  return s.reps ?? 0
}

export function trendOf(s: SetValues, prev: SetValues | undefined): Trend {
  if (!prev) return 'new'
  const weighted = !!(s.weight || prev.weight)
  const a = score(s, weighted)
  const b = score(prev, weighted)
  if (Math.abs(a - b) <= Math.max(a, b) * 0.001) return 'same'
  return a > b ? 'up' : 'down'
}

/**
 * How to show a set. Upkeep exercises are never compared, and a weaker set
 * reads as an ordinary finished one unless you ask to see them (Settings).
 */
export function shownTrend(entry: LogEntry, index: number, showWeaker: boolean): Trend {
  if (!entry.progress) return 'new'
  const t = trendOf(entry.sets[index], entry.previous?.sets[index])
  return t === 'down' && !showWeaker ? 'same' : t
}

/** What changed since last time, in words: ["+5 lb", "−1 rep"]. */
export function changes(s: SetValues, prev: SetValues, ex: Exercise, wu: Unit, dist: Unit) {
  const out: string[] = []
  const add = (now: number | null, was: number | null, unit: (n: number) => string) => {
    if (now == null || was == null) return
    const d = +(now - was).toFixed(2)
    if (d) out.push(`${d > 0 ? '+' : '−'}${fmt(Math.abs(d))} ${unit(Math.abs(d))}`)
  }
  const show = (v: number | null, u: Unit) => (v == null ? null : toDisplay(v, u))
  if (ex.tracksWeight) add(show(s.weight, wu), show(prev.weight, wu), () => wu.label)
  if (ex.tracksReps) add(s.reps, prev.reps, (n) => (n === 1 ? 'rep' : 'reps'))
  if (ex.tracksDistance) add(show(s.distanceM, dist), show(prev.distanceM, dist), () => dist.label)
  if (ex.tracksTime) add(s.durationSec, prev.durationSec, () => 's')
  return out
}

/** One set on the session's chart. */
export interface QuoteSet {
  id: number
  /** the exercise's place in the workout, from 1 */
  number: number
  exercise: string
  /** "Set 2" */
  label: string
  text: string
  done: boolean
  /** ms, when it was finished; null for older logs and sets filled in later */
  at: number | null
  trend: Trend
  /** how far it lifts the line: 1 for a set done, more for beating last time, less for a weaker one, never down */
  lift: number
  /** kg moved */
  load: number
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

export function quoteOf(exercises: LogEntry[], wu: Unit, distOf: (e: Exercise) => Unit, showWeaker: boolean): QuoteSet[] {
  return exercises.flatMap((e, at) => {
    const before = (e.progress && e.previous?.sets) || []
    return e.sets.map((s: LoggedSet, i) => {
      const prev = before[i]
      const byWeight = !!(s.weight || prev?.weight)
      const was = prev ? score(prev, byWeight) : 0
      const move = was > 0 ? score(s, byWeight) / was - 1 : 0
      return {
        id: s.id,
        number: at + 1,
        exercise: e.exercise.name,
        label: `Set ${i + 1}`,
        text: setText(s, wu, distOf(e.exercise)),
        done: s.completed,
        at: s.completedAt ? new Date(s.completedAt).getTime() : null,
        trend: shownTrend(e, i, showWeaker),
        // a few percent is a real gain in the gym: make it show
        lift: 1 + (move > 0.001 ? clamp(move * 8, 0.4, 1.5) : clamp(move * 2, -0.5, 0)),
        load: (s.weight ?? 0) * (s.reps ?? 0) * (s.perSide ? 2 : 1),
      }
    })
  })
}
