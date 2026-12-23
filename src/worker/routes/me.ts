import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { users } from '../db/schema'
import type { AppEnv } from '../env'

// The current user's display preferences. Stored values are always kg / meters.
const app = new Hono<AppEnv>()

/** Seconds of rest after a set; 0 = no rest timer. */
export const validRestSec = (n: unknown): n is number => Number.isInteger(n) && (n === 0 || ((n as number) >= 15 && (n as number) <= 900))

const prefs = { units: users.units, distanceUnits: users.distanceUnits, isAdmin: users.isAdmin, email: users.email, restSec: users.restSec, showWeaker: users.showWeaker }

app.get('/', async (c) => {
  const [u] = await c.get('db').select(prefs).from(users).where(eq(users.id, c.get('userId')))
  return c.json(u ?? { units: 'kg', distanceUnits: 'metric', isAdmin: false, email: null, restSec: 90, showWeaker: false })
})

app.patch('/', async (c) => {
  const b = await c.req.json<{ units?: string; distanceUnits?: string; restSec?: number; showWeaker?: boolean }>()
  if (b.units !== undefined && b.units !== 'kg' && b.units !== 'lb') throw new HTTPException(400, { message: 'units must be kg or lb' })
  if (b.distanceUnits !== undefined && b.distanceUnits !== 'metric' && b.distanceUnits !== 'imperial')
    throw new HTTPException(400, { message: 'distanceUnits must be metric or imperial' })
  if (b.restSec !== undefined && !validRestSec(b.restSec))
    throw new HTTPException(400, { message: 'restSec must be a whole number of seconds, 15 to 900, or 0 for no rest timer' })
  const [u] = await c
    .get('db')
    .update(users)
    .set({
      units: b.units as 'kg' | 'lb' | undefined,
      distanceUnits: b.distanceUnits as 'metric' | 'imperial' | undefined,
      restSec: b.restSec,
      showWeaker: b.showWeaker,
    })
    .where(eq(users.id, c.get('userId')))
    .returning(prefs)
  return c.json(u)
})

export default app
