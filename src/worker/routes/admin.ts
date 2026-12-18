import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { AppEnv } from '../env'

// Dev-only: run raw SQL statements against the local D1 (used by the seed
// script, since `cf d1 query` has no local mode). Refuses non-localhost hosts.
const app = new Hono<AppEnv>()

app.post('/sql', async (c) => {
  const host = new URL(c.req.url).hostname
  if (host !== 'localhost' && host !== '127.0.0.1') throw new HTTPException(403, { message: 'local only' })
  const stmts = await c.req.json<string[]>()
  if (stmts.length) await c.env.DB.batch(stmts.map((s) => c.env.DB.prepare(s)))
  return c.json({ ok: true, count: stmts.length })
})

export default app
