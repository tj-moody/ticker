import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { users } from '../db/schema'
import type { AppEnv } from '../env'

// The current user's display preferences. Stored values are always kg / meters.
const app = new Hono<AppEnv>()

const prefs = { units: users.units, distanceUnits: users.distanceUnits, isAdmin: users.isAdmin, email: users.email }

app.get('/', async (c) => {
  const [u] = await c.get('db').select(prefs).from(users).where(eq(users.id, c.get('userId')))
  return c.json(u ?? { units: 'kg', distanceUnits: 'metric', isAdmin: false, email: null })
})

app.patch('/', async (c) => {
  const b = await c.req.json<{ units?: string; distanceUnits?: string }>()
  if (b.units !== undefined && b.units !== 'kg' && b.units !== 'lb') throw new HTTPException(400, { message: 'units must be kg or lb' })
  if (b.distanceUnits !== undefined && b.distanceUnits !== 'metric' && b.distanceUnits !== 'imperial')
    throw new HTTPException(400, { message: 'distanceUnits must be metric or imperial' })
  const [u] = await c
    .get('db')
    .update(users)
    .set({ units: b.units as 'kg' | 'lb' | undefined, distanceUnits: b.distanceUnits as 'metric' | 'imperial' | undefined })
    .where(eq(users.id, c.get('userId')))
    .returning(prefs)
  return c.json(u)
})

export default app
