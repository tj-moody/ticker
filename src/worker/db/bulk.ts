// Reading or writing many rows within D1's limits.
import { max } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import type { Ctx, getDb } from '../env'
import { exercises, logExercises, logs, programs, workoutExercises, workouts } from './schema'

/** Next free id per table, counting up from the current max. */
export async function nextIds(c: Ctx) {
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
export function inserts<T extends SQLiteTable>(db: ReturnType<typeof getDb>, table: T, rows: T['$inferInsert'][]) {
  if (!rows.length) return []
  const cols = Math.max(...rows.map((r) => Object.keys(r).length))
  const per = Math.max(1, Math.floor(100 / cols))
  const out = []
  for (let i = 0; i < rows.length; i += per) out.push(db.insert(table).values(rows.slice(i, i + per)))
  return out
}

/** Run a query per chunk of ids (D1 caps bound parameters per statement). */
export async function inChunks<I, R>(ids: I[], q: (chunk: I[]) => Promise<R[]>) {
  const out: R[] = []
  for (let i = 0; i < ids.length; i += 90) out.push(...(await q(ids.slice(i, i + 90))))
  return out
}
