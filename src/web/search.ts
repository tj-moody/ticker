import type { Exercise } from './api'

// Exercise search: any word order, gym shorthand ("db", "rdl"), muscles and
// equipment, spelling slips. Best match first, favoring what you actually do.

const ALIASES: Record<string, string[]> = {
  db: ['dumbbell'],
  bb: ['barbell'],
  kb: ['kettlebell'],
  bw: ['body only'],
  bodyweight: ['body only'],
  ez: ['e z'],
  rdl: ['romanian deadlift'],
  sldl: ['stiff legged deadlift'],
  dl: ['deadlift'],
  ohp: ['overhead press', 'military press', 'shoulder press'],
  overhead: ['overhead', 'military'],
  bss: ['bulgarian split squat', 'split squat'],
  bulgarian: ['bulgarian', 'split squat'],
  cgbp: ['close grip bench press'],
  skullcrusher: ['skullcrusher', 'lying triceps press'],
  pec: ['pec', 'chest'],
  pecs: ['chest'],
  abs: ['abdominals', 'ab'],
  core: ['core', 'abdominals'],
  quads: ['quadriceps'],
  delts: ['shoulders', 'delt'],
  hams: ['hamstrings'],
  back: ['back', 'lats'],
}

const words = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[^a-z0-9/ -]/g, '').split(/[^a-z0-9]+/).filter(Boolean)
/** "presses"/"press", "curls"/"curl" compare equal. */
const stem = (w: string) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)

interface Entry {
  name: string[]
  /** neighbors joined, so "pullup" finds "Pull-Up" */
  joined: string[]
  primary: string[]
  other: string[]
}
const cache = new WeakMap<Exercise, Entry>()
function entry(e: Exercise): Entry {
  let x = cache.get(e)
  if (!x) {
    const name = words(e.name).map(stem)
    x = {
      name,
      joined: name.slice(1).map((w, i) => name[i] + w),
      primary: e.primaryMuscles.flatMap(words).map(stem),
      other: [...e.secondaryMuscles.flatMap(words), ...words(e.equipment ?? ''), ...words(e.category ?? '')].map(stem),
    }
    cache.set(e, x)
  }
  return x
}

/** Within `max` typos (swapped neighbors count as one)? */
function near(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return false
  let before: number[] = []
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1)
    }
    before = prev
    prev = row
  }
  return prev[b.length] <= max
}

function wordScore(raw: string, x: Entry, alone: boolean): number {
  const q = stem(raw)
  if (x.name.includes(q)) return 10
  if (x.joined.includes(q)) return 9
  if (alone && x.primary.includes(q)) return 10 // "hamstrings": what trains them, not just what's named after them
  if (x.name.some((w) => w.startsWith(q))) return 8
  if (q.length > 3 && x.joined.some((w) => w.startsWith(q))) return 7
  if (x.primary.some((w) => w.startsWith(q))) return 6
  if (q.length > 2 && x.name.some((w) => w.includes(q))) return 4
  if (x.other.some((w) => w.startsWith(q))) return 3
  if (q.length > 3) {
    const max = q.length > 7 ? 2 : 1
    // compare with the start of longer words too, for a slip in a half-typed word
    if ([...x.name, ...x.joined].some((w) => near(q, w, max) || (w.length > q.length && near(q, w.slice(0, q.length), 1)))) return 2
  }
  return 0
}

function phraseScore(phrase: string, x: Entry, alone: boolean) {
  let sum = 0
  const parts = phrase.split(' ')
  for (const p of parts) {
    const s = wordScore(p, x, alone && parts.length === 1)
    if (!s) return 0
    sum += s
  }
  return sum / parts.length
}

/** Matches for `query`, best first. `sessions`: how often you've logged each exercise. */
export function searchExercises(list: Exercise[], query: string, sessions?: Map<number, number>): Exercise[] {
  const typed = words(query)
  if (!typed.length) return list
  const plain = typed.map(stem).join('') // no spaces: "benchpress" is "bench press"
  const muscle = typed.length === 1 ? stem(ALIASES[typed[0]]?.[0] ?? typed[0]) : null
  const hits: { e: Exercise; score: number }[] = []
  for (const e of list) {
    const x = entry(e)
    let sum = 0
    for (const t of typed) {
      const best = Math.max(...(ALIASES[t] ?? [t]).map((p) => phraseScore(p, x, typed.length === 1)))
      if (!best) {
        sum = 0
        break
      }
      sum += best
    }
    if (!sum) continue
    const name = x.name.join('')
    // "squat" means the Barbell Squat before the Squat Jerk
    const lift = name.replace(/^(barbell|dumbbell)/, '')
    const score =
      sum / typed.length +
      (muscle && x.primary.includes(muscle) ? (e.mechanic === 'compound' ? 2 : 0) + (e.equipment === 'dumbbell' ? 0.5 : 0) + x.name.length * 0.2 : name === plain ? 6 : lift === plain ? 4 : lift !== name && lift.startsWith(plain) ? 3 : name.endsWith(plain) || name.startsWith(plain) ? 2 : name.includes(plain) ? 1 : 0) +
      (e.equipment === 'barbell' ? 0.5 : 0) -
      (e.category === 'strength' ? 0.3 : e.category === 'stretching' ? -2 : 0) -
      x.name.length * 0.25 + // the plain version before its many variants
      Math.min(4, (sessions?.get(e.id) ?? 0) && 2 + (sessions?.get(e.id) ?? 0) * 0.25)
    hits.push({ e, score })
  }
  return hits.sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name)).map((h) => h.e)
}
