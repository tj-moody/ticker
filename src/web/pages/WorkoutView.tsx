import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api, type LoggedSet, type WorkoutFull } from '../api'
import { ExercisePicker } from '../components/ExercisePicker'
import { SetInputs } from '../components/SetInputs'

export default function WorkoutView() {
  const id = Number(useParams().id)
  const qc = useQueryClient()
  const navigate = useNavigate()
  const key = ['workout', id]
  const { data: w, error } = useQuery({ queryKey: key, queryFn: () => api.get<WorkoutFull>(`/workouts/${id}`) })
  const refetch = () => qc.invalidateQueries({ queryKey: key })
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())

  // Optimistic local update, debounced PATCH per set.
  const patchSet = (setId: number, patch: Partial<LoggedSet>) => {
    qc.setQueryData<WorkoutFull>(key, (old) =>
      old && {
        ...old,
        exercises: old.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => (s.id === setId ? { ...s, ...patch } : s)) })),
      },
    )
    clearTimeout(timers.current.get(setId))
    timers.current.set(
      setId,
      setTimeout(() => {
        const s = qc.getQueryData<WorkoutFull>(key)?.exercises.flatMap((e) => e.sets).find((x) => x.id === setId)
        if (s) api.patch(`/workouts/sets/${setId}`, s).catch(refetch)
      }, 400),
    )
  }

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
  return (
    <section className="stack">
      <div className="row">
        <h2 style={{ margin: 0 }}>{w.date}</h2>
        <span style={{ marginLeft: 'auto' }} />
        {w.finishedAt ? (
          <button className="ghost" onClick={() => finish.mutate(false)}>Reopen</button>
        ) : (
          <button className="chip" onClick={() => finish.mutate(true)}>Finish</button>
        )}
        <button className="ghost" onClick={() => confirm('Delete this workout?') && remove.mutate()}>Delete</button>
      </div>
      {w.exercises.map((we) => (
        <div key={we.id} className="card stack" style={{ gap: 6 }}>
          <div className="row">
            <strong>{we.exercise.name}</strong>
            <span style={{ marginLeft: 'auto' }} />
            <button className="linklike" onClick={() => delExercise.mutate(we.id)}>remove</button>
          </div>
          {we.sets.map((s, i) => (
            <div key={s.id} className="row" style={{ opacity: s.completed ? 0.55 : 1 }}>
              <input type="checkbox" checked={s.completed} onChange={(e) => patchSet(s.id, { completed: e.target.checked })} />
              <span className="dim" style={{ width: '1.5em' }}>{i + 1}</span>
              <SetInputs mode="log" exercise={we.exercise} value={s} onChange={(v) => patchSet(s.id, v)} />
              <button className="linklike" onClick={() => delSet.mutate(s.id)}>×</button>
            </div>
          ))}
          <div>
            <button className="linklike" onClick={() => addSet.mutate(we.id)}>+ set</button>
          </div>
        </div>
      ))}
      <ExercisePicker onPick={(e) => addExercise.mutate(e.id)} />
    </section>
  )
}
