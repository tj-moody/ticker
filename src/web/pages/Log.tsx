import type { CSSProperties } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router'
import { addDays, parseDate } from '../../shared/schedule'
import { api, type CalendarData, type Workout, type WorkoutListItem } from '../api'
import { LogList, planSummary, shortDate } from '../components/LogList'
import { AddActivity } from '../components/ActivitySheet'
import { Check } from '../components/Check'
import { AddWorkoutMenu } from '../components/PlayButton'
import { useDay } from '../day'
import { decodePick, startChoices, useStartLog } from '../startLog'
import { useUnits } from '../units'
import { useExercises } from './Exercises'

export default function Log() {
  const navigate = useNavigate()
  const units = useUnits()
  const { date, weekStart, cal, recent, planned, doneToday, allDone, next } = useDay()
  const { data: library = [] } = useQuery({ queryKey: ['workouts'], queryFn: () => api.get<WorkoutListItem[]>('/workouts') })
  const plans = useQueries({
    queries: planned.map((e) => ({ queryKey: ['workout', e.workoutId], queryFn: () => api.get<Workout>(`/workouts/${e.workoutId}`) })),
  })
  const { data: exercises = [] } = useExercises()
  const exById = new Map(exercises.map((e) => [e.id, e]))
  const start = useStartLog(date)

  const inProgress = recent.filter((w) => !w.finishedAt)
  const name = (id: number) => cal?.workouts[id] ?? 'Workout'
  const programName = (id: number) => cal?.programs.find((p) => p.id === id)?.name
  const several = (cal?.programs.length ?? 0) > 1

  const activities = recent.filter((l) => l.date === date && l.name).map((l) => l.name)
  const resting = cal != null && cal.programs.length > 0 && planned.length === 0

  return (
    <section className="today-page">
      <div className="today-top">
        <h1>{new Date(parseDate(date)).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })}</h1>
        {cal && <Week start={weekStart} today={date} cal={cal} />}
      </div>

      {inProgress.map((w) => (
        <button key={w.id} className="resume" onClick={() => navigate(`/logs/${w.id}`)}>
          <span className="fill-candle" style={{ '--f': w.setsTotal ? w.setsDone / w.setsTotal : 0 } as CSSProperties} aria-hidden />
          <span className="list-main">
            <span className="list-title">{w.workoutName ?? 'Freestyle'}</span>
            <span className="dim small-text">
              {w.setsDone} of {w.setsTotal} sets{w.date !== date && `, started ${shortDate(w.date)}`}
            </span>
          </span>
          <span className="resume-go">Resume</span>
        </button>
      ))}

      {!cal ? (
        <div className="stage today-stage loading" aria-busy="true" />
      ) : !cal.programs.length ? (
        <div className="stage today-stage idle">
          <h2>Nothing scheduled</h2>
          <p>
            Turn on a program in <Link to="/programs">Programs</Link> to see each day's workout here, or start one now.
          </p>
        </div>
      ) : resting ? (
        <div className="stage today-stage rest-day">
          <h2>{activities.length ? activities.join(' and ') : 'Rest day'}</h2>
          {next && <p>{next}</p>}
        </div>
      ) : allDone ? (
        <div className="stage today-stage day-done">
          <Check />
          <h2>Done for today</h2>
          <p>{planned.length === 1 ? "You finished today's workout." : `You finished all ${planned.length} of today's workouts.`} {next}</p>
          <LogList rows={doneToday.filter((l) => planned.some((e) => e.workoutId === l.workoutId))} showDate={false} />
        </div>
      ) : (
        planned.map((e, i) => {
          const w = plans[i]?.data
          const done = doneToday.find((l) => l.workoutId === e.workoutId)
          const open = inProgress.find((l) => l.workoutId === e.workoutId && l.date === date)
          return (
            <div key={`${e.programId}-${e.workoutId}`} className={`stage today-stage${done ? ' review' : ''}`}>
              <h2>{name(e.workoutId!)}</h2>
              <p>
                {done ? `Done, ${done.setsDone} of ${done.setsTotal} sets.` : w ? `${w.exercises.length} exercises, ${w.exercises.reduce((n, x) => n + x.sets.length, 0)} sets` : ' '}
                {several && !done && `, from ${programName(e.programId)}`}
              </p>
              {!done && w && w.exercises.length > 0 && (
                <ul className="today-plan">
                  {w.exercises.map((item) => {
                    const ex = exById.get(item.exerciseId)
                    return (
                      <li key={item.id}>
                        <span>{ex?.name ?? 'Exercise'}</span>
                        <span>{planSummary(item.sets, units.distance(ex))}</span>
                      </li>
                    )
                  })}
                </ul>
              )}
              <div className="stage-actions">
                {done || open ? (
                  <button className="stage-main" onClick={() => navigate(`/logs/${(done ?? open)!.id}`)}>{done ? 'See how it went' : 'Resume'}</button>
                ) : (
                  <button className="stage-main" onClick={() => start.mutate({ workoutId: e.workoutId, programId: e.programId })} disabled={start.isPending}>
                    Start
                  </button>
                )}
              </div>
            </div>
          )
        })
      )}

      <div className="row">
      <AddWorkoutMenu
        label={planned.length > 0 && !allDone ? 'Do a different workout' : allDone ? 'Do another workout' : 'Start a workout'}
        choices={startChoices(date, cal, library)}
        onPick={(v) => start.mutate(decodePick(v))}
        disabled={start.isPending}
      />
      <AddActivity date={date} />
      </div>
      {start.error && <span className="error">{start.error.message}</span>}

      <div className="stack recent">
        <h2>Recent</h2>
        <LogList rows={recent.filter((w) => w.finishedAt && w.date <= date).slice(0, 15)} empty="Finished workouts show up here." />
      </div>
    </section>
  )
}

/** This week at a glance: filled for done, outlined for planned. */
function Week({ start, today, cal }: { start: string; today: string; cal: CalendarData }) {
  return (
    <Link to="/calendar" className="week">
      {Array.from({ length: 7 }, (_, i) => {
        const d = addDays(start, i)
        const day = new Date(parseDate(d))
        const done = d <= today && cal.logs.some((l) => l.date === d && l.finishedAt)
        const planned = d >= today && (cal.scheduled[d]?.some((e) => e.workoutId != null) || cal.logs.some((l) => l.date === d && l.name))
        const state = done ? 'done' : planned ? 'planned' : d < today ? 'nothing logged' : 'rest'
        const full = day.toLocaleDateString(undefined, { weekday: 'long', timeZone: 'UTC' })
        return (
          <span key={d} className={[done ? 'done' : planned ? 'planned' : '', d === today && 'today'].filter(Boolean).join(' ')} role="img" aria-label={`${full}: ${state}`}>
            <i />
            {day.toLocaleDateString(undefined, { weekday: 'narrow', timeZone: 'UTC' })}
          </span>
        )
      })}
    </Link>
  )
}
