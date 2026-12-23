import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { accessEmail, userForEmail } from './auth'
import { getDb, type AppEnv } from './env'
import admin from './routes/admin'
import backup from './routes/backup'
import calendar from './routes/calendar'
import exercises from './routes/exercises'
import me from './routes/me'
import programs from './routes/programs'
import transfer from './routes/transfer'
import logs from './routes/logs'
import workouts from './routes/workouts'

const app = new Hono<AppEnv>().basePath('/api')

app.use(async (c, next) => {
  c.set('db', getDb(c.env.DB))
  // local dev (`cf dev`) has no Access in front; deployed builds always verify
  const dev = Number(c.env.AUTH_DEV_USER)
  c.set('userId', dev > 0 ? dev : await userForEmail(c, await accessEmail(c)))
  await next()
})

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status)
  console.error(err)
  return c.json({ error: 'internal error' }, 500)
})

app.get('/health', (c) => c.json({ ok: true }))
app.route('/me', me)
app.route('/backup', backup)
app.route('/exercises', exercises)
app.route('/', transfer) // /programs/import, /programs/:id/export, /workouts/import
app.route('/', programs) // /programs
app.route('/workouts', workouts)
app.route('/logs', logs)
app.route('/calendar', calendar)
app.route('/admin', admin)

app.notFound((c) => c.json({ error: 'not found' }, 404))

export default app
