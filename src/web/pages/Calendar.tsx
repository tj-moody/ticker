import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { addDays, parseDate } from '../../shared/schedule'
import { api, today, type CalendarData, type Log, type LogSummary, type ScheduledEntry, type WorkoutListItem } from '../api'
import { ActivitySheet, AddActivity } from '../components/ActivitySheet'
import { LogList } from '../components/LogList'
import { AddWorkoutMenu, PlayButton } from '../components/PlayButton'
import { restack } from '../stack'
import { decodePick, encodePick, startChoices, useStartLog } from '../startLog'

const pad = (n: number) => String(n).padStart(2, '0')
const longDate = (d: string) =>
  new Date(parseDate(d)).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

export default function Calendar() {
  const navigate = useNavigate()
  const now = today()
  const [month, setMonth] = useState(now.slice(0, 7)) // YYYY-MM
  const [selected, setSelected] = useState<string | null>(now)
  const [activity, setActivity] = useState<Log | null>(null)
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
      <div className="row cal-bar">
        <h1>{label}</h1>
        {month !== now.slice(0, 7) && <button className="chip small" onClick={() => { setMonth(now.slice(0, 7)); setSelected(now) }}>Today</button>}
        <button className="icon-btn" aria-label="Previous month" onClick={() => shift(-1)}>‹</button>
        <button className="icon-btn" aria-label="Next month" onClick={() => shift(1)}>›</button>
      </div>
      <div className="cal">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="head">{d}</div>)}
        {cells.map((d) => {
          const logged = data?.logs.filter((w) => w.date === d) ?? []
          const entries = data?.scheduled[d] ?? []
          // plans only from today on: past days show what actually happened
          const planned = d >= now ? entries.filter((e) => e.workoutId != null) : []
          const changed = d >= now && entries.some((e) => e.overridden || e.pausedAt)
          const cls = [
            'day',
            d.slice(0, 7) !== month && 'out',
            d === now && 'today',
            d <= now && logged.some((w) => w.finishedAt) && 'has-done',
            d === selected && 'selected',
            changed && 'changed',
          ]
            .filter(Boolean)
            .join(' ')
          return (
            <div key={d} className={cls} onClick={() => setSelected(d)}>
              <button className="date" aria-pressed={d === selected} aria-label={longDate(d)}>{Number(d.slice(8))}</button>
              {logged.map((w) => (
                <button
                  key={w.id}
                  className={w.name ? `activity${d > now ? ' ahead' : ''}` : `logged${w.finishedAt ? '' : ' open'}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (w.name) setActivity(w)
                    else navigate(`/logs/${w.id}`)
                  }}
                >
                  <span>{w.name ? w.name : w.workoutId != null ? (data?.workouts[w.workoutId] ?? 'Workout') : 'Freestyle'}</span>
                </button>
              ))}
              {/* still-to-do planned workouts; ones already logged that day are shown above */}
              {planned
                .filter((e) => !logged.some((l) => l.workoutId === e.workoutId))
                .map((e) => <div key={`${e.programId}-${e.workoutId}`} className="planned"><span>{data?.workouts[e.workoutId!]}</span></div>)}
              {logged.length === 0 && changed && planned.length === 0 && <div className="planned rest"><span>Rest</span></div>}
            </div>
          )
        })}
      </div>
      {selected && data && <DayPanel key={selected} date={selected} data={data} />}
      {activity && <ActivitySheet activity={activity} onClose={() => setActivity(null)} />}
    </section>
  )
}

function DayPanel({ date, data }: { date: string; data: CalendarData }) {
  const qc = useQueryClient()
  const now = today()
  const future = date >= now
  const entries = data.scheduled[date] ?? []
  const planned = future ? entries.filter((e) => e.workoutId != null) : []
  const logged = data.logs.filter((w) => w.date === date)
  const changed = future && entries.some((e) => e.overridden || e.pausedAt)
  // follows the schedule (including edits made here) unless you pick another workout from the menu
  const [picked, setPicked] = useState<string | null>(null)
  const todo = planned.filter((e) => !logged.some((l) => l.workoutId === e.workoutId))
  const pick = picked ?? (todo[0] ? encodePick({ workoutId: todo[0].workoutId, programId: todo[0].programId }) : '')

  const refresh = () => {
    setPicked(null) // a schedule edit wins over an earlier pick
    qc.invalidateQueries({ queryKey: ['calendar'] })
    qc.invalidateQueries({ queryKey: ['logs'] })
  }
  const start = useStartLog(date, refresh)
  const { data: library = [] } = useQuery({ queryKey: ['workouts'], queryFn: () => api.get<WorkoutListItem[]>('/workouts') })
  const { data: summaries = [] } = useQuery({
    queryKey: ['logs', date],
    queryFn: () => api.get<LogSummary[]>(`/logs?from=${date}&to=${date}`),
    enabled: logged.length > 0,
  })
  const choices = startChoices(date, data, library)
  const pickName = choices.find((c) => c.value === pick)?.label ?? 'workout'

  return (
    <div className="card day-panel">
      <div className="row day-panel-head">
        <h2>{longDate(date)}</h2>
        {changed && <span className="dim small-text">changed</span>}
      </div>

      {logged.length > 0 && <LogList rows={summaries} showDate={false} />}

      {/* start today / log a past day; activities can go on any day */}
      <div className="row day-panel-section">
        {date <= now &&
          (date === now && todo.length > 0 ? (
            // a planned workout for today, not started yet: the big button
            <PlayButton
              verb="Start"
              name={pickName}
              onStart={() => start.mutate(decodePick(pick))}
              disabled={start.isPending}
              choices={choices}
              value={pick}
              onChoose={setPicked}
            />
          ) : (
            <AddWorkoutMenu
              label={date === now ? (logged.length ? 'Another workout' : 'Start a workout') : 'Log a workout'}
              choices={choices}
              onPick={(v) => start.mutate(decodePick(v))}
              disabled={start.isPending}
            />
          ))}
        <AddActivity date={date} />
      </div>

      {/* schedule edits, one row per active program: today and later */}
      {future && data.programs.length > 0 && (
        <div className="day-panel-section stack" style={{ gap: 10 }}>
          <h3>Change the schedule</h3>
          {data.programs.map((p) => (
            <ProgramDay
              key={p.id}
              date={date}
              data={data}
              program={p}
              entries={entries.filter((e) => e.programId === p.id)}
              library={library}
              showName={data.programs.length > 1}
              onChanged={refresh}
            />
          ))}
        </div>
      )}

      {!data.programs.length && future && (
        <p className="dim small-text" style={{ margin: 0 }}>Turn on a program to schedule workouts.</p>
      )}
      {start.error && <p className="error" style={{ margin: 0 }}>{start.error.message}</p>}
    </div>
  )
}

/** One program's workouts on one date, with change / move / push back. Other programs are unaffected. */
function ProgramDay({
  date,
  data,
  program,
  entries,
  library,
  showName,
  onChanged,
}: {
  date: string
  data: CalendarData
  program: CalendarData['programs'][number]
  entries: ScheduledEntry[]
  library: WorkoutListItem[]
  showName: boolean
  onChanged: () => void
}) {
  const now = today()
  const pid = program.id
  const [moving, setMoving] = useState(false)
  const [moveTo, setMoveTo] = useState(addDays(date, 1))
  const change = useMutation({
    mutationFn: (workoutIds: number[]) => api.put(`/calendar/overrides/${date}`, { programId: pid, workoutIds }),
    onSuccess: onChanged,
  })
  const reset = useMutation({ mutationFn: () => api.del(`/calendar/overrides/${date}?programId=${pid}`), onSuccess: onChanged })
  const move = useMutation({ mutationFn: () => api.post('/calendar/move', { programId: pid, from: date, to: moveTo }), onSuccess: onChanged })
  const push = useMutation({ mutationFn: () => api.post('/calendar/push', { programId: pid, from: date }), onSuccess: onChanged })
  const unpush = useMutation({ mutationFn: () => api.del(`/calendar/push/${date}?programId=${pid}`), onSuccess: onChanged })
  const err = [change, reset, move, push, unpush].find((m) => m.error)?.error

  // the program's own workouts first, then the rest of the library
  const own = program.workoutIds.map((id) => ({ id, name: data.workouts[id] ?? 'Workout' }))
  const others = library.filter((w) => !program.workoutIds.includes(w.id))
  const stack = entries.flatMap((e) => e.workoutId ?? [])
  const names = stack.map((id) => data.workouts[id] ?? 'Workout').join(' and ')
  const overridden = entries.some((e) => e.overridden)
  const pausedAt = entries.some((e) => e.pausedAt)
  const options = (skip: number[]) => {
    const rest = others.filter((w) => !skip.includes(w.id))
    return (
      <>
        {own.filter((w) => !skip.includes(w.id)).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        {rest.length > 0 && (
          <optgroup label="Other workouts">
            {rest.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </optgroup>
        )}
      </>
    )
  }

  return (
    <div className="stack program-day" style={{ gap: 6 }}>
      {showName && <span className="entry-program">{program.name}</span>}
      <div className="row">
        {(stack.length ? stack : [null]).map((v, i) => (
          <label key={i} className="tool-select" title="Do a different workout (or rest) on this day only">
            <span className="dim">{v == null ? 'Rest, change to' : i ? 'then' : 'Change to'}</span>
            <select value={v ?? ''} disabled={change.isPending} onChange={(e) => change.mutate(restack(stack, i, e.target.value ? Number(e.target.value) : null))}>
              <option value="">{stack.length > 1 ? 'Take out' : 'Rest'}</option>
              {options([])}
            </select>
            <span className="caret" aria-hidden />
          </label>
        ))}
        {stack.length > 0 && (
          <label className="tool-select" title="Do another workout as well, on this day only">
            <select className="add" value="" disabled={change.isPending} onChange={(e) => change.mutate(restack(stack, stack.length, Number(e.target.value)))} aria-label="Add a workout to this day">
              <option value="" disabled hidden>+ Add</option>
              {options(stack)}
            </select>
            <span className="caret" aria-hidden />
          </label>
        )}
        {stack.length > 0 && (
          <button className={`chip small${moving ? ' selected' : ''}`} onClick={() => setMoving(!moving)} title={`Do ${names} on another day instead; this day becomes rest`}>
            Move…
          </button>
        )}
        {program.scheduleKind === 'cycle' && (
          <button
            className="chip small"
            onClick={() => push.mutate()}
            disabled={push.isPending}
            title={`Insert a rest day in ${program.name} here; its later days shift one day. Other programs stay put.`}
          >
            Push back a day
          </button>
        )}
      </div>
      {moving && stack.length > 0 && (
        <div className="row inset">
          <span className="dim small-text">Move {names} to</span>
          <input type="date" value={moveTo} min={now} onChange={(e) => setMoveTo(e.target.value)} />
          <button className="chip small primary" onClick={() => move.mutate(undefined, { onSuccess: () => setMoving(false) })} disabled={!moveTo || move.isPending}>
            Move
          </button>
          <button className="linklike dim small-text" onClick={() => setMoving(false)}>cancel</button>
        </div>
      )}
      {(overridden || pausedAt) && (
        <div className="row dim small-text">
          {overridden && <span>Changed for this day only.</span>}
          {overridden && <button className="linklike small-text" onClick={() => reset.mutate()}>Reset to schedule</button>}
          {pausedAt && <span>Cycle pushed back from here.</span>}
          {pausedAt && <button className="linklike small-text" onClick={() => unpush.mutate()}>Undo push</button>}
        </div>
      )}
      {err && <p className="error" style={{ margin: 0 }}>{err.message}</p>}
    </div>
  )
}
