import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { addDays, parseDate } from '../../shared/schedule'
import { api, today, type CalendarData, type WorkoutFull, type WorkoutSummary } from '../api'
import { WorkoutList } from '../components/WorkoutList'
import { AddWorkoutMenu, PlayButton } from '../components/PlayButton'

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
  // follows the schedule (including edits made here) unless you pick another workout from the ▾
  const [picked, setPicked] = useState<string | null>(null)
  const scheduledDay = sched?.programDayIds[0]
  const logDay = picked ?? (scheduledDay != null ? String(scheduledDay) : '')

  const refresh = () => {
    setPicked(null) // a schedule edit wins over an earlier pick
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
  const { data: summaries = [] } = useQuery({
    queryKey: ['workouts', date],
    queryFn: () => api.get<WorkoutSummary[]>(`/workouts?from=${date}&to=${date}`),
    enabled: logged.length > 0,
  })
  const choices = [...(program?.days.map((d) => ({ value: String(d.id), label: d.name })) ?? []), { value: '', label: 'Empty workout' }]
  const logName = logDay ? (program?.days.find((d) => String(d.id) === logDay)?.name ?? 'workout') : 'Empty workout'
  const [moving, setMoving] = useState(false)

  return (
    <div className="card day-panel">
      <div className="row day-panel-head">
        <strong>{longDate(date)}</strong>
        {future && (sched?.overridden || sched?.pausedAt) && <span className="dim small-text">changed</span>}
      </div>

      {logged.length > 0 && <WorkoutList rows={summaries} showDate={false} />}

      {/* start today / log a past day */}
      {date <= now && (
        <div className="row day-panel-section">
          {date === now && logged.length === 0 && scheduledDay != null ? (
            // today's planned workout, not started yet: the big ▶
            <PlayButton
              verb="Start"
              name={logName}
              onStart={() => start.mutate(logDay ? Number(logDay) : null)}
              disabled={start.isPending}
              choices={choices}
              value={logDay}
              onChoose={setPicked}
            />
          ) : (
            <AddWorkoutMenu
              label={date === now ? (logged.length ? 'Another workout' : 'Start a workout') : 'Log a workout'}
              choices={choices}
              onPick={(v) => start.mutate(v ? Number(v) : null)}
              disabled={start.isPending}
            />
          )}
        </div>
      )}

      {/* schedule edits: today and later */}
      {future && program && (
        <div className="day-panel-section stack" style={{ gap: 8 }}>
          <span className="eyebrow">Schedule</span>
          <div className="row">
            <label className="tool-select" title="Do a different workout (or rest) on this day only">
              <span className="dim">Change to</span>
              <select
                value={planned.length ? String(planned[0]) : ''}
                onChange={(e) => change.mutate(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">Rest</option>
                {program.days.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <span className="caret" aria-hidden>▾</span>
            </label>
            {planned.length > 0 && (
              <button className={`chip small${moving ? ' selected' : ''}`} onClick={() => setMoving(!moving)} title="Do this workout on another day instead; this day becomes rest">
                Move…
              </button>
            )}
            {program.scheduleKind === 'cycle' && (
              <button className="chip small" onClick={() => push.mutate()} disabled={push.isPending} title="Insert a rest day here; everything after shifts one day later">
                Push back a day
              </button>
            )}
          </div>
          {moving && planned.length > 0 && (
            <div className="row inset">
              <span className="dim small-text">Move {plannedName} to</span>
              <input type="date" value={moveTo} min={now} onChange={(e) => setMoveTo(e.target.value)} />
              <button className="chip small primary" onClick={() => move.mutate(undefined, { onSuccess: () => setMoving(false) })} disabled={!moveTo || move.isPending}>
                Move
              </button>
              <button className="linklike dim small-text" onClick={() => setMoving(false)}>cancel</button>
            </div>
          )}
          {(sched?.overridden || sched?.pausedAt) && (
            <div className="row dim small-text">
              {sched?.overridden && <span>Changed for this day only.</span>}
              {sched?.overridden && <button className="linklike small-text" onClick={() => reset.mutate()}>Reset to schedule</button>}
              {sched?.pausedAt && <span>Cycle pushed back from here.</span>}
              {sched?.pausedAt && <button className="linklike small-text" onClick={() => unpush.mutate()}>Undo push</button>}
            </div>
          )}
        </div>
      )}

      {!program && future && <p className="dim small-text" style={{ margin: 0 }}>Set a current program to schedule workouts.</p>}
      {err && <p className="error" style={{ margin: 0 }}>{err.message}</p>}
    </div>
  )
}
