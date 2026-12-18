import { drizzle } from 'drizzle-orm/d1'
import type { Context } from 'hono'
import * as schema from './db/schema'

export type AppEnv = {
  Bindings: { DB: D1Database; ACCESS_TEAM: string; ACCESS_AUD: string; AUTH_DEV_USER: string }
  Variables: { userId: number; db: ReturnType<typeof getDb> }
}

export const getDb = (d1: D1Database) => drizzle(d1, { schema })

export type Ctx = Context<AppEnv>

export const intParam = (c: Ctx, name: string) => {
  const n = Number(c.req.param(name))
  return Number.isInteger(n) ? n : NaN
}
