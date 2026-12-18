import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { api, today, type CalendarData, type Workout, type WorkoutFull } from '../api'

export default function Log() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const date = today()
  const { data: cal } = useQuery({
    queryKey: ['calendar', date, date],
    queryFn: () => api.get<CalendarData>(`/calendar?from=${date}&to=${date}`),
  })
  const { data: recent = [] } = useQuery({ queryKey: ['workouts'], queryFn: () => api.get<Workout[]>('/workouts') })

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
  const dayName = (id: number | null) => (id == null ? 'Freestyle' : cal?.days[id] ?? 'Workout')

  return (
    <section className="stack">
      <div>
        <h4>Today · {date}</h4>
        <div className="row">
          {planned.length === 0 && <span className="dim">Rest day.</span>}
          {planned.map((id) => (
            <button key={id} className="chip primary" onClick={() => start.mutate(id)}>Start {dayName(id)}</button>
          ))}
          <button className="ghost" onClick={() => start.mutate(null)}>Start empty workout</button>
        </div>
      </div>
      {inProgress.length > 0 && (
        <div>
          <h4>In progress</h4>
          {inProgress.map((w) => (
            <button key={w.id} className="chip" onClick={() => navigate(`/workouts/${w.id}`)}>
              {w.date} · {dayName(w.programDayId)}
            </button>
          ))}
        </div>
      )}
      <div>
        <h4>Recent</h4>
        <table>
          <tbody>
            {recent.slice(0, 20).map((w) => (
              <tr key={w.id} className="clickable" onClick={() => navigate(`/workouts/${w.id}`)}>
                <td>{w.date}</td>
                <td className="dim">{w.finishedAt ? 'done' : 'in progress'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
