// Pure date -> program day resolution, shared by worker and web.

export type ScheduleKind = 'weekly' | 'cycle'

export interface Schedule {
  kind: ScheduleKind
  anchor: string | null // YYYY-MM-DD, required for cycle
  slots: { position: number; programDayId: number | null }[]
  /** cycle only: rest days inserted at `date`; later dates shift by `days` */
  pauses?: { date: string; days: number }[]
}

export type Overrides = Map<string, number | null> // date -> programDayId (null = rest)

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

/** Program day ids scheduled on a date (empty = rest). */
export function scheduledOn(date: string, s: Schedule, overrides?: Overrides): number[] {
  if (overrides?.has(date)) {
    const o = overrides.get(date)
    return o == null ? [] : [o]
  }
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
  return s.slots
    .filter((x) => x.position === pos && x.programDayId != null)
    .map((x) => x.programDayId!)
}

/** Resolve every date in [from, to] inclusive. */
export function resolveRange(from: string, to: string, s: Schedule, overrides?: Overrides) {
  const out: { date: string; programDayIds: number[] }[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) {
    out.push({ date: d, programDayIds: scheduledOn(d, s, overrides) })
  }
  return out
}
