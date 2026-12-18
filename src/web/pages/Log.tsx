import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router'
import { addDays } from '../../shared/schedule'
import { api, today, type CalendarData, type ProgramFull, type WorkoutFull, type WorkoutSummary } from '../api'
import { ExerciseThumb } from '../components/ExerciseImages'
import { WorkoutList, planSummary, shortDate } from '../components/WorkoutList'
import { PlayButton } from '../components/PlayButton'
import { useUnits } from '../units'
import { useExercises } from './Exercises'

export default function Log() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const units = useUnits()
  const date = today()
  // two weeks ahead, to say when the next workout is on a rest day
  const { data: cal } = useQuery({
    queryKey: ['calendar', date, addDays(date, 13)],
    queryFn: () => api.get<CalendarData>(`/calendar?from=${date}&to=${addDays(date, 13)}`),
  })
  const { data: recent = [] } = useQuery({ queryKey: ['workouts'], queryFn: () => api.get<WorkoutSummary[]>('/workouts') })
  const programId = cal?.activeProgram?.id
  const { data: program } = useQuery({
    queryKey: ['program', programId],
    queryFn: () => api.get<ProgramFull>(`/programs/${programId}`),
    enabled: programId != null,
  })
  const { data: exercises = [] } = useExercises()
  const exById = new Map(exercises.map((e) => [e.id, e]))

  const start = useMutation({
    mutationFn: (programDayId: number | null) => api.post<WorkoutFull>('/workouts', { date, programDayId }),
    onSuccess: (w) => {
      qc.invalidateQueries({ queryKey: ['workouts'] })
      qc.invalidateQueries({ queryKey: ['calendar'] })
      navigate(`/workouts/${w.id}`)
    },
  })

  const planned = cal?.scheduled[0]?.programDayIds ?? []
  const inProgress = recent.filter((w) => !w.finishedAt)
  const doneToday = recent.filter((w) => w.date === date && w.finishedAt)
  const next = cal?.scheduled.slice(1).find((s) => s.programDayIds.length)
  const nextLabel = next && (next.date === addDays(date, 1) ? 'tomorrow' : shortDate(next.date))
  const name = (id: number) => cal?.days[id] ?? 'Workout'

  return (
    <section className="stack">
      {inProgress.map((w) => (
        <button key={w.id} className="card resume-card" onClick={() => navigate(`/workouts/${w.id}`)}>
          <span className="stack" style={{ gap: 0 }}>
            <span className="eyebrow">In progress{w.date !== date ? ` · ${shortDate(w.date)}` : ''}</span>
            <strong>{w.dayName ?? 'Freestyle'}</strong>
            <span className="dim small-text">{w.setsDone}/{w.setsTotal} sets done</span>
          </span>
          <span className="chip primary">Resume →</span>
        </button>
      ))}

      <div className="card today-card stack">
        <span className="eyebrow">Today · {shortDate(date)}</span>
        {!cal ? (
          <span className="dim">Loading…</span>
        ) : !cal.activeProgram ? (
          <>
            <h2 className="today-title">No current program</h2>
            <span className="dim">
              Pick one in <Link to="/programs">Programs</Link> to get a schedule, or just start a workout.
            </span>
          </>
        ) : planned.length === 0 ? (
          <>
            <h2 className="today-title">Rest day</h2>
            {next && (
              <span className="dim">
                Next: {next.programDayIds.map(name).join(' + ')} {nextLabel}
              </span>
            )}
          </>
        ) : (
          planned.map((id) => {
            const day = program?.days.find((d) => d.id === id)
            return (
              <div key={id} className="stack" style={{ gap: 8 }}>
                <h2 className="today-title">
                  {name(id)}
                  {doneToday.some((w) => w.programDayId === id) && <span className="done-tag">✓ done</span>}
                </h2>
                {!doneToday.some((w) => w.programDayId === id) && (
                  <PlayButton verb="Start" name={name(id)} onStart={() => start.mutate(id)} disabled={start.isPending} />
                )}
                {day && day.exercises.length > 0 && (
                  <div className="today-plan">
                    {day.exercises.map((de) => {
                      const ex = exById.get(de.exerciseId)
                      return (
                        <div key={de.id} className="today-plan-row">
                          {ex && <ExerciseThumb exercise={ex} />}
                          <span className="list-title">{ex?.name ?? 'Exercise'}</span>
                          <span className="dim small-text">{planSummary(de.sets, units.distance(ex))}</span>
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
          <button className="linklike dim small-text" onClick={() => start.mutate(null)} disabled={start.isPending}>
            {doneToday.length || planned.length === 0 ? 'Start an empty workout' : 'or start an empty workout'}
          </button>
        </div>
        {start.error && <span className="error">{start.error.message}</span>}
      </div>

      <h4>Recent</h4>
      <WorkoutList rows={recent.filter((w) => w.finishedAt).slice(0, 15)} empty="Finished workouts show up here." />
    </section>
  )
}
