import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

// Seeds built-in exercises from yuhonas/free-exercise-db (public domain, ~870).
//   tsx scripts/seed-exercises.ts --local [url]   dev server must be running (default http://localhost:5173)
//   tsx scripts/seed-exercises.ts --remote        via `cf d1 query --batch`, id read from cloudflare.config.ts
// (`cf d1 query` has no --local mode, hence the dev-only endpoint for local.)
// Idempotent: upserts on source_id and leaves the tracks_* flags alone on
// re-seed, so hand-fixed metrics survive.

const BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main'

interface Src {
  id: string
  name: string
  force: string | null
  level: string
  mechanic: string | null
  equipment: string | null
  primaryMuscles: string[]
  secondaryMuscles: string[]
  instructions: string[]
  category: string
  images: string[]
}

// Best-guess default metrics; easy to correct per-exercise in the app.
function metrics(e: Src) {
  const n = e.name.toLowerCase()
  const timed = /plank|hold|hang|wall sit|isometric|l-sit|hollow body/.test(n)
  if (e.category === 'stretching' || timed) return { w: 0, r: 0, t: 1, d: 0 }
  if (e.category === 'cardio') return { w: 0, r: 0, t: 1, d: 1 }
  if (/sprint|shuttle|carry|walk|sled/.test(n)) return { w: /carry|sled/.test(n) ? 1 : 0, r: 0, t: 0, d: 1 }
  if (e.category === 'plyometrics' || e.equipment === 'body only' || e.equipment == null) return { w: 0, r: 1, t: 0, d: 0 }
  return { w: 1, r: 1, t: 0, d: 0 }
}

const q = (v: string | null | undefined) => (v == null ? 'NULL' : `'${v.replaceAll("'", "''")}'`)
const j = (v: unknown) => q(JSON.stringify(v))

const res = await fetch(`${BASE}/dist/exercises.json`)
if (!res.ok) throw new Error(`fetch failed: ${res.status}`)
const data = (await res.json()) as Src[]

const out = [`INSERT INTO users (id, name, units) VALUES (1, 'me', 'kg') ON CONFLICT(id) DO NOTHING;`]
for (const e of data) {
  const m = metrics(e)
  const perSide = /single|one[- ]arm|one[- ]leg|unilateral|side plank|copenhagen/i.test(e.name) ? 1 : 0
  const images = e.images.map((p) => `${BASE}/exercises/${p}`)
  out.push(
    `INSERT INTO exercises (source_id, name, category, equipment, mechanic, primary_muscles, secondary_muscles, instructions, images, tracks_weight, tracks_reps, tracks_time, tracks_distance, per_side_default) VALUES (` +
      [q(e.id), q(e.name), q(e.category), q(e.equipment), q(e.mechanic), j(e.primaryMuscles), j(e.secondaryMuscles), j(e.instructions), j(images), m.w, m.r, m.t, m.d, perSide].join(', ') +
      `) ON CONFLICT(source_id) DO UPDATE SET name=excluded.name, category=excluded.category, equipment=excluded.equipment, mechanic=excluded.mechanic, primary_muscles=excluded.primary_muscles, secondary_muscles=excluded.secondary_muscles, instructions=excluded.instructions, images=excluded.images;`,
  )
}

const [mode, arg] = process.argv.slice(2)
const CHUNK = 100

if (mode === '--local') {
  const url = arg ?? 'http://localhost:5173'
  for (let i = 0; i < out.length; i += CHUNK) {
    const r = await fetch(`${url}/api/admin/sql`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(out.slice(i, i + CHUNK)),
    })
    if (!r.ok) throw new Error(`seed failed at ${i}: ${r.status} ${await r.text()}`)
  }
  console.log(`seeded ${data.length} exercises into ${url}`)
} else if (mode === '--remote') {
  const id = readFileSync('cloudflare.config.ts', 'utf8').match(/const D1_ID = '([^']+)'/)?.[1]
  if (!id || id.startsWith('00000000-')) throw new Error('set the real D1_ID in cloudflare.config.ts first')
  mkdirSync('.seed', { recursive: true })
  for (let i = 0; i < out.length; i += CHUNK) {
    const file = `.seed/batch-${i / CHUNK}.json`
    writeFileSync(file, JSON.stringify(out.slice(i, i + CHUNK).map((sql) => ({ sql }))))
    execFileSync('cf', ['d1', 'query', id, '--batch', `@${file}`, '--quiet'], { stdio: ['ignore', 'ignore', 'inherit'] })
    console.log(`  ${Math.min(i + CHUNK, out.length)}/${out.length}`)
  }
  console.log(`seeded ${data.length} exercises into remote D1 ${id}`)
} else {
  console.error('usage: seed-exercises.ts --local [url] | --remote')
  process.exit(1)
}
