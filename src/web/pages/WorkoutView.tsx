import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api, describeSet, type LoggedSet, type SetValues, type WorkoutFull } from '../api'
import { ExercisePicker } from '../components/ExercisePicker'
import { RestTimer, fmtDuration, startRest, useNow } from '../components/RestTimer'
import { SetInputs } from '../components/SetInputs'

const sameSet = (a: SetValues, b: SetValues) =>
  a.reps === b.reps && a.weight === b.weight && a.durationSec === b.durationSec && a.distanceM === b.distanceM

/** "3 × 8 @ 100kg" when uniform, else "8 @ 100kg, 6 @ 110kg" */
function summarize(sets: SetValues[]) {
  if (!sets.length) return ''
  if (sets.every((s) => sameSet(s, sets[0]))) return `${sets.length} × ${describeSet(sets[0])}`
  return sets.map(describeSet).join(', ')
}

const shortDate = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export default function WorkoutView() {
  const id = Number(useParams().id)
  const qc = useQueryClient()
  const navigate = useNavigate()
  const key = ['workout', id]
  const { data: w, error } = useQuery({ queryKey: key, queryFn: () => api.get<WorkoutFull>(`/workouts/${id}`) })
  const refetch = () => qc.invalidateQueries({ queryKey: key })
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())
  const now = useNow(1000)

  const send = (setId: number) => {
    clearTimeout(timers.current.get(setId))
    timers.current.delete(setId)
    const s = qc.getQueryData<WorkoutFull>(key)?.exercises.flatMap((e) => e.sets).find((x) => x.id === setId)
    if (s) api.patch(`/workouts/sets/${setId}`, s).catch(refetch)
  }

  // Optimistic local update; typing is debounced, completing a set saves now.
  const patchSet = (setId: number, patch: Partial<LoggedSet>, immediate = false) => {
    qc.setQueryData<WorkoutFull>(key, (old) =>
      old && {
        ...old,
        exercises: old.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => (s.id === setId ? { ...s, ...patch } : s)) })),
      },
    )
    clearTimeout(timers.current.get(setId))
    if (immediate) send(setId)
    else timers.current.set(setId, setTimeout(() => send(setId), 400))
  }

  // flush pending edits when leaving the page
  useEffect(() => {
    const pending = timers.current
    const flush = () => [...pending.keys()].forEach(send)
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const addSet = useMutation({ mutationFn: (weId: number) => api.post(`/workouts/exercises/${weId}/sets`), onSuccess: refetch })
  const delSet = useMutation({ mutationFn: (setId: number) => api.del(`/workouts/sets/${setId}`), onSuccess: refetch })
  const addExercise = useMutation({ mutationFn: (exerciseId: number) => api.post(`/workouts/${id}/exercises`, { exerciseId }), onSuccess: refetch })
  const delExercise = useMutation({ mutationFn: (weId: number) => api.del(`/workouts/exercises/${weId}`), onSuccess: refetch })
  const finish = useMutation({
    mutationFn: (finished: boolean) => api.patch(`/workouts/${id}`, { finished }),
    onSuccess: () => {
      refetch()
      qc.invalidateQueries({ queryKey: ['workouts'] })
      qc.invalidateQueries({ queryKey: ['calendar'] })
    },
  })
  const remove = useMutation({
    mutationFn: () => api.del(`/workouts/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workouts'] })
      qc.invalidateQueries({ queryKey: ['calendar'] })
      navigate('/log')
    },
  })

  if (error) return <p className="error">{error.message}</p>
  if (!w) return <p className="dim">Loading…</p>

  const all = w.exercises.flatMap((e) => e.sets)
  const doneCount = all.filter((s) => s.completed).length
  const started = w.startedAt ? new Date(w.startedAt).getTime() : null
  const ended = w.finishedAt ? new Date(w.finishedAt).getTime() : now
  const duration = started ? (ended - started) / 1000 : null

  return (
    <section className="stack workout">
      <div className="row">
        <h2 style={{ margin: 0 }}>{shortDate(w.date)}</h2>
        <span className="dim">
          {doneCount}/{all.length} sets{duration != null && ` · ${fmtDuration(duration)}`}
        </span>
        <span style={{ marginLeft: 'auto' }} />
        {w.finishedAt ? (
          <button className="ghost" onClick={() => finish.mutate(false)}>Reopen</button>
        ) : (
          <button className="chip" onClick={() => finish.mutate(true)}>Finish</button>
        )}
      </div>

      {w.exercises.map((we) => {
        const exDone = we.sets.length > 0 && we.sets.every((s) => s.completed)
        return (
          <div key={we.id} className={`card stack exercise-card${exDone ? ' all-done' : ''}`} style={{ gap: 6 }}>
            <div className="row">
              <strong>{we.exercise.name}</strong>
              <span style={{ marginLeft: 'auto' }} />
              <button className="linklike" onClick={() => confirm(`Remove ${we.exercise.name}?`) && delExercise.mutate(we.id)}>remove</button>
            </div>
            {we.previous && (
              <div className="dim small-text">
                Last ({shortDate(we.previous.date)}): {summarize(we.previous.sets)}
              </div>
            )}
            {we.sets.map((s, i) => (
              <div key={s.id} className={`set-row${s.completed ? ' completed' : ''}`}>
                <button
                  className={`check${s.completed ? ' on' : ''}`}
                  aria-label={s.completed ? 'Mark set not done' : 'Mark set done'}
                  onClick={() => {
                    patchSet(s.id, { completed: !s.completed }, true)
                    if (!s.completed) startRest()
                  }}
                >
                  ✓
                </button>
                <span className="dim set-num">{i + 1}</span>
                <SetInputs mode="log" exercise={we.exercise} value={s} onChange={(v) => patchSet(s.id, v)} />
                <button className="linklike set-del" onClick={() => delSet.mutate(s.id)} aria-label="Delete set">×</button>
              </div>
            ))}
            <div>
              <button className="linklike" onClick={() => addSet.mutate(we.id)}>+ set</button>
            </div>
          </div>
        )
      })}

      <ExercisePicker onPick={(e) => addExercise.mutate(e.id)} />

      <div className="row" style={{ marginTop: '1rem' }}>
        <button className="ghost" onClick={() => confirm('Delete this workout?') && remove.mutate()}>Delete workout</button>
      </div>
      <RestTimer />
    </section>
  )
}
