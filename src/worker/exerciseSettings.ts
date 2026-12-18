import { and, eq, inArray } from 'drizzle-orm'
import { exerciseSettings, exercises } from './db/schema'
import type { Ctx } from './env'

type Row = typeof exercises.$inferSelect
type Setting = typeof exerciseSettings.$inferSelect

/** An exercise as this user sees it: plus whether they've hidden it. */
export const applySetting = (e: Row, s?: Setting) => ({ ...e, hidden: s?.hidden ?? false })

export async function settingsFor(c: Ctx, ids?: number[]) {
  if (ids && !ids.length) return new Map<number, Setting>()
  const rows = await c
    .get('db')
    .select()
    .from(exerciseSettings)
    .where(and(eq(exerciseSettings.userId, c.get('userId')), ids ? inArray(exerciseSettings.exerciseId, ids) : undefined))
  return new Map(rows.map((r) => [r.exerciseId, r]))
}

export async function withSettings(c: Ctx, rows: Row[]) {
  const s = await settingsFor(c, rows.length > 50 ? undefined : rows.map((r) => r.id))
  return rows.map((r) => applySetting(r, s.get(r.id)))
}
