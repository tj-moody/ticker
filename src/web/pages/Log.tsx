import { useQueries, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router'
import { addDays } from '../../shared/schedule'
import { api, today, type CalendarData, type LogSummary, type Workout, type WorkoutListItem } from '../api'
import { ExerciseThumb } from '../components/ExerciseImages'
import { LogList, planSummary, shortDate } from '../components/LogList'
import { AddWorkoutMenu, PlayButton } from '../components/PlayButton'
import { decodePick, startChoices, useStartLog } from '../startLog'
import { useUnits } from '../units'
import { useExercises } from './Exercises'

export default function Log() {
  const navigate = useNavigate()
  const units = useUnits()
  const date = today()
  // two weeks ahead, to say when the next workout is on a rest day
  const { data: cal } = useQuery({
    queryKey: ['calendar', date, addDays(date, 13)],
    queryFn: () => api.get<CalendarData>(`/calendar?from=${date}&to=${addDays(date, 13)}`),
  })
  const { data: recent = [] } = useQuery({ queryKey: ['logs'], queryFn: () => api.get<LogSummary[]>('/logs') })
  const { data: library = [] } = useQuery({ queryKey: ['workouts'], queryFn: () => api.get<WorkoutListItem[]>('/workouts') })
  const planned = (cal?.scheduled[date] ?? []).filter((e) => e.workoutId != null)
  const plans = useQueries({
    queries: planned.map((e) => ({ queryKey: ['workout', e.workoutId], queryFn: () => api.get<Workout>(`/workouts/${e.workoutId}`) })),
  })
  const { data: exercises = [] } = useExercises()
  const exById = new Map(exercises.map((e) => [e.id, e]))
  const start = useStartLog(date)

  const inProgress = recent.filter((w) => !w.finishedAt)
  const doneToday = recent.filter((w) => w.date === date && w.finishedAt)
  const nextDate = Array.from({ length: 13 }, (_, i) => addDays(date, i + 1)).find((d) => cal?.scheduled[d]?.some((e) => e.workoutId != null))
  const nextNames = nextDate ? cal!.scheduled[nextDate].flatMap((e) => (e.workoutId == null ? [] : [cal!.workouts[e.workoutId]])) : []
  const nextLabel = nextDate && (nextDate === addDays(date, 1) ? 'tomorrow' : shortDate(nextDate))
  const name = (id: number) => cal?.workouts[id] ?? 'Workout'
  const programName = (id: number) => cal?.programs.find((p) => p.id === id)?.name
  const several = (cal?.programs.length ?? 0) > 1

  return (
    <section className="stack">
      {inProgress.map((w) => (
        <button key={w.id} className="card resume-card" onClick={() => navigate(`/logs/${w.id}`)}>
          <span className="stack" style={{ gap: 0 }}>
            <span className="eyebrow">In progress{w.date !== date ? ` · ${shortDate(w.date)}` : ''}</span>
            <strong>{w.workoutName ?? 'Freestyle'}</strong>
            <span className="dim small-text">{w.setsDone}/{w.setsTotal} sets done</span>
          </span>
          <span className="chip primary">Resume →</span>
        </button>
      ))}

      <div className="card today-card stack">
        <span className="eyebrow">Today · {shortDate(date)}</span>
        {!cal ? (
          <span className="dim">Loading…</span>
        ) : !cal.programs.length ? (
          <>
            <h2 className="today-title">No active program</h2>
            <span className="dim">
              Turn one on in <Link to="/programs">Programs</Link> to get a schedule, or just start a workout.
            </span>
          </>
        ) : planned.length === 0 ? (
          <>
            <h2 className="today-title">Rest day</h2>
            {nextDate && (
              <span className="dim">
                Next: {nextNames.join(' + ')} {nextLabel}
              </span>
            )}
          </>
        ) : (
          planned.map((e, i) => {
            const w = plans[i]?.data
            const done = doneToday.some((l) => l.workoutId === e.workoutId)
            return (
              <div key={`${e.programId}-${e.workoutId}`} className="stack today-entry" style={{ gap: 8 }}>
                <h2 className="today-title">
                  {name(e.workoutId!)}
                  {done && <span className="done-tag">✓ done</span>}
                </h2>
                {several && <span className="entry-program">{programName(e.programId)}</span>}
                {!done && (
                  <PlayButton
                    verb="Start"
                    name={name(e.workoutId!)}
                    onStart={() => start.mutate({ workoutId: e.workoutId, programId: e.programId })}
                    disabled={start.isPending}
                  />
                )}
                {w && w.exercises.length > 0 && (
                  <div className="today-plan">
                    {w.exercises.map((item) => {
                      const ex = exById.get(item.exerciseId)
                      return (
                        <div key={item.id} className="today-plan-row">
                          {ex?.images.length ? <ExerciseThumb exercise={ex} /> : <span aria-hidden />}
                          <span className="list-title">{ex?.name ?? 'Exercise'}</span>
                          <span className="dim small-text">{planSummary(item.sets, units.distance(ex))}</span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })
        )}
        <div>
          <AddWorkoutMenu
            label={planned.some((e) => !doneToday.some((l) => l.workoutId === e.workoutId)) ? 'Something else' : 'Start a workout'}
            choices={startChoices(date, cal, library)}
            onPick={(v) => start.mutate(decodePick(v))}
            disabled={start.isPending}
          />
        </div>
        {start.error && <span className="error">{start.error.message}</span>}
      </div>

      <h4>Recent</h4>
      <LogList rows={recent.filter((w) => w.finishedAt).slice(0, 15)} empty="Finished workouts show up here." />
    </section>
  )
}
