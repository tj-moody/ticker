import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { addDays, parseDate } from '../../shared/schedule'
import { api, today, type CalendarData, type WorkoutFull } from '../api'

const pad = (n: number) => String(n).padStart(2, '0')
const longDate = (d: string) =>
  new Date(parseDate(d)).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

export default function Calendar() {
  const navigate = useNavigate()
  const now = today()
  const [month, setMonth] = useState(now.slice(0, 7)) // YYYY-MM
  const [selected, setSelected] = useState<string | null>(now)
  const first = `${month}-01`
  const gridStart = addDays(first, -new Date(parseDate(first)).getUTCDay())
  const gridEnd = addDays(gridStart, 41)

  const { data } = useQuery({
    queryKey: ['calendar', gridStart, gridEnd],
    queryFn: () => api.get<CalendarData>(`/calendar?from=${gridStart}&to=${gridEnd}`),
  })

  const shift = (n: number) => {
    const [y, m] = month.split('-').map(Number)
    const d = new Date(Date.UTC(y, m - 1 + n, 1))
    setMonth(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`)
  }

  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))
  const label = new Date(parseDate(first)).toLocaleString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })

  return (
    <section className="stack">
      <div className="row">
        <button className="ghost" onClick={() => shift(-1)}>←</button>
        <strong style={{ minWidth: '9em', textAlign: 'center' }}>{label}</strong>
        <button className="ghost" onClick={() => shift(1)}>→</button>
        <button className="ghost" onClick={() => { setMonth(now.slice(0, 7)); setSelected(now) }}>Today</button>
        {data?.activeProgram && <span className="dim small-text" style={{ marginLeft: 'auto' }}>{data.activeProgram.name}</span>}
      </div>
      <div className="cal">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="head">{d}</div>)}
        {cells.map((d) => {
          const logged = data?.workouts.filter((w) => w.date === d) ?? []
          const sched = data?.scheduled.find((s) => s.date === d)
          // plans only from today on: past days show what actually happened
          const planned = d >= now ? sched?.programDayIds ?? [] : []
          const cls = [
            'day',
            d.slice(0, 7) !== month && 'out',
            d === now && 'today',
            logged.some((w) => w.finishedAt) && 'has-done',
            d === selected && 'selected',
            d >= now && (sched?.overridden || sched?.pausedAt) && 'changed',
          ]
            .filter(Boolean)
            .join(' ')
          return (
            <div key={d} className={cls} onClick={() => setSelected(d)}>
              <div className="date">{Number(d.slice(8))}</div>
              {logged.map((w) => (
                <button
                  key={w.id}
                  className="linklike logged"
                  style={{ display: 'block', color: 'var(--text)', textAlign: 'left' }}
                  onClick={(e) => {
                    e.stopPropagation()
                    navigate(`/workouts/${w.id}`)
                  }}
                >
                  {w.finishedAt ? '✓' : '…'} {w.programDayId != null ? data?.days[w.programDayId] ?? 'Workout' : 'Workout'}
                </button>
              ))}
              {logged.length === 0 && planned.map((id) => <div key={id} className="planned">{data?.days[id]}</div>)}
              {logged.length === 0 && d >= now && (sched?.overridden || sched?.pausedAt) && planned.length === 0 && <div className="planned">rest</div>}
            </div>
          )
        })}
      </div>
      {selected && data && <DayPanel key={selected} date={selected} data={data} />}
    </section>
  )
}

function DayPanel({ date, data }: { date: string; data: CalendarData }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const now = today()
  const future = date >= now
  const sched = data.scheduled.find((s) => s.date === date)
  const planned = future ? sched?.programDayIds ?? [] : []
  const logged = data.workouts.filter((w) => w.date === date)
  const program = data.activeProgram
  const [moveTo, setMoveTo] = useState(addDays(date, 1))
  const [logDay, setLogDay] = useState<string>(planned[0] != null ? String(planned[0]) : '')

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['calendar'] })
    qc.invalidateQueries({ queryKey: ['workouts'] })
  }
  const change = useMutation({
    mutationFn: (programDayId: number | null) => api.put(`/calendar/overrides/${date}`, { programDayId }),
    onSuccess: refresh,
  })
  const reset = useMutation({ mutationFn: () => api.del(`/calendar/overrides/${date}`), onSuccess: refresh })
  const move = useMutation({ mutationFn: () => api.post('/calendar/move', { from: date, to: moveTo }), onSuccess: refresh })
  const push = useMutation({ mutationFn: () => api.post('/calendar/push', { from: date }), onSuccess: refresh })
  const unpush = useMutation({ mutationFn: () => api.del(`/calendar/push/${date}`), onSuccess: refresh })
  const start = useMutation({
    mutationFn: (programDayId: number | null) => api.post<WorkoutFull>('/workouts', { date, programDayId }),
    onSuccess: (w) => {
      refresh()
      navigate(`/workouts/${w.id}`)
    },
  })
  const err = [change, reset, move, push, unpush, start].find((m) => m.error)?.error

  const plannedName = planned.length ? planned.map((id) => data.days[id]).join(' + ') : 'Rest'

  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="row">
        <strong>{longDate(date)}</strong>
        {future && program && (
          <span className="dim">
            · {plannedName}
            {sched?.overridden && ' (changed)'}
          </span>
        )}
      </div>

      {logged.length > 0 && (
        <div className="row">
          {logged.map((w) => (
            <button key={w.id} className="chip small" onClick={() => navigate(`/workouts/${w.id}`)}>
              {w.finishedAt ? '✓' : 'In progress:'} {w.programDayId != null ? data.days[w.programDayId] ?? 'Workout' : 'Workout'} →
            </button>
          ))}
        </div>
      )}

      {/* log / start */}
      {date <= now && (
        <div className="row">
          {program && (
            <select value={logDay} onChange={(e) => setLogDay(e.target.value)} aria-label="Workout to log">
              <option value="">Empty workout</option>
              {program.days.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          )}
          <button className={`chip small${date === now ? ' primary' : ''}`} onClick={() => start.mutate(logDay ? Number(logDay) : null)} disabled={start.isPending}>
            {date === now ? 'Start workout' : 'Log workout for this day'}
          </button>
        </div>
      )}

      {/* schedule edits: today and later */}
      {future && program && (
        <>
          <div className="row">
            <span className="dim small-text" style={{ width: '5.5em' }}>Change to</span>
            <select
              value={planned.length ? String(planned[0]) : ''}
              onChange={(e) => change.mutate(e.target.value ? Number(e.target.value) : null)}
              aria-label="Change scheduled workout"
            >
              <option value="">Rest</option>
              {program.days.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            {sched?.overridden && (
              <button className="linklike" onClick={() => reset.mutate()}>reset to schedule</button>
            )}
          </div>
          {planned.length > 0 && (
            <div className="row">
              <span className="dim small-text" style={{ width: '5.5em' }}>Move to</span>
              <input type="date" value={moveTo} min={now} onChange={(e) => setMoveTo(e.target.value)} />
              <button className="chip small" onClick={() => move.mutate()} disabled={!moveTo || move.isPending}>Move</button>
            </div>
          )}
          {program.scheduleKind === 'cycle' && (
            <div className="row">
              <button className="chip small" onClick={() => push.mutate()} disabled={push.isPending}>Push cycle back a day</button>
              {sched?.pausedAt ? (
                <button className="linklike" onClick={() => unpush.mutate()}>undo push</button>
              ) : (
                <span className="dim small-text">Inserts a rest day here; everything after shifts one day later.</span>
              )}
            </div>
          )}
        </>
      )}

      {!program && future && <p className="dim small-text" style={{ margin: 0 }}>Set a current program to schedule workouts.</p>}
      {err && <p className="error" style={{ margin: 0 }}>{err.message}</p>}
    </div>
  )
}
