import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { BackButton } from '../components/BackButton'
import { api, today, type Exercise, type SetValues, type Workout } from '../api'
import { ExercisePicker } from '../components/ExercisePicker'
import { ExerciseThumb } from '../components/ExerciseImages'
import { PlayButton } from '../components/PlayButton'
import { SetsEditor } from '../components/SetsEditor'
import { useStartLog } from '../startLog'
import { useExercises } from './Exercises'

// One workout from the library. It's shared: every program that schedules it
// sees edits made here. "Copy" makes a separate variant.

type DraftItem = { exerciseId: number; notes: string | null; supersetGroup: number | null; sets: SetValues[] }

export const blankSet = (e?: Exercise): SetValues => ({
  reps: e?.tracksReps ? 8 : null,
  weight: null,
  durationSec: e?.tracksTime ? 30 : null,
  distanceM: e?.tracksDistance ? (e.longDistance ? 5000 : 20) : null,
  perSide: e?.perSideDefault ?? false,
  rpe: null,
})

export default function WorkoutDetail() {
  const id = Number(useParams().id)
  const qc = useQueryClient()
  const navigate = useNavigate()
  const key = ['workout', id]
  const { data: w, error } = useQuery({ queryKey: key, queryFn: () => api.get<Workout>(`/workouts/${id}`) })
  const refresh = () => {
    qc.invalidateQueries({ queryKey: key })
    qc.invalidateQueries({ queryKey: ['workouts'] })
    qc.invalidateQueries({ queryKey: ['program'] })
    qc.invalidateQueries({ queryKey: ['calendar'] })
  }
  const rename = useMutation({ mutationFn: (name: string) => api.patch(`/workouts/${id}`, { name }), onSuccess: refresh })
  const copy = useMutation({
    mutationFn: () => api.post<Workout>(`/workouts/${id}/copy`),
    onSuccess: (c) => {
      refresh()
      navigate(`/workouts/${c.id}`)
    },
  })
  const remove = useMutation({
    mutationFn: () => api.del(`/workouts/${id}`),
    onSuccess: () => {
      refresh()
      navigate('/programs')
    },
  })
  const start = useStartLog(today())

  if (error) return <p className="error">{error.message}</p>
  if (!w) return <p className="dim">Loading…</p>
  const err = [rename, copy, remove, start].find((m) => m.error)?.error
  return (
    <section className="stack">
      <BackButton fallback="/programs" />
      <div className="row">
        <h2
          style={{ margin: 0 }}
          className="editable-title"
          title="Rename"
          onClick={() => {
            const name = prompt('Rename workout', w.name)?.trim()
            if (name && name !== w.name) rename.mutate(name)
          }}
        >
          {w.name}
        </h2>
        <span style={{ marginLeft: 'auto' }} />
        <button className="ghost" onClick={() => copy.mutate()} disabled={copy.isPending} title="A separate copy you can change without affecting this one">
          Copy
        </button>
        <button
          className="ghost danger"
          onClick={() => confirm(`Delete ${w.name}? Past logs keep their sets.`) && remove.mutate()}
          title={w.programs.length ? 'Take it out of every schedule first' : undefined}
        >
          Delete
        </button>
      </div>
      <div className="dim small-text">
        {w.programs.length ? (
          <>
            In{' '}
            {w.programs.map((p, i) => (
              <span key={p.id}>
                {i > 0 && ', '}
                <Link to={`/programs/${p.id}`}>{p.name}</Link>
              </span>
            ))}
            {w.programs.length > 1 && ' · changes here show up in each'}
          </>
        ) : (
          'Not scheduled in any program'
        )}
      </div>
      <PlayButton verb="Start" name={`${w.name} now`} onStart={() => start.mutate({ workoutId: w.id, programId: null })} disabled={start.isPending} />
      <PlanEditor key={JSON.stringify(w.exercises)} workout={w} onSaved={refresh} />
      {err && <p className="error">{err.message}</p>}
    </section>
  )
}

function PlanEditor({ workout, onSaved }: { workout: Workout; onSaved: () => void }) {
  const { data: all = [] } = useExercises()
  const byId = new Map(all.map((e) => [e.id, e]))
  const initial = (): DraftItem[] =>
    workout.exercises.map((e) => ({
      exerciseId: e.exerciseId,
      notes: e.notes,
      supersetGroup: e.supersetGroup,
      // plans don't carry weight; it's pre-filled from history when logging
      sets: e.sets.map(({ reps, durationSec, distanceM, perSide, rpe }) => ({ reps, weight: null, durationSec, distanceM, perSide, rpe })),
    }))
  const [items, setItems] = useState<DraftItem[]>(initial)
  const [dirty, setDirty] = useState(false)
  const update = (next: DraftItem[]) => {
    setItems(next)
    setDirty(true)
  }
  const save = useMutation({
    mutationFn: () => api.put(`/workouts/${workout.id}/exercises`, items),
    onSuccess: () => {
      setDirty(false)
      onSaved()
    },
  })

  return (
    <div className="card day-card">
      <div className="row day-head">
        <strong>Exercises</strong>
        <span className="dim small-text">{items.length}</span>
        <span style={{ marginLeft: 'auto' }} />
        {dirty && (
          <>
            <button className="linklike dim small-text" onClick={() => { setItems(initial()); setDirty(false) }}>discard</button>
            <button className="chip small primary" onClick={() => save.mutate()} disabled={save.isPending}>
              Save
            </button>
          </>
        )}
      </div>
      <div className="plan-list">
        {items.length === 0 && <p className="dim small-text" style={{ margin: 0 }}>No exercises yet.</p>}
        {items.map((item, i) => {
          const ex = byId.get(item.exerciseId)
          const setItem = (it: DraftItem) => update(items.map((x, j) => (j === i ? it : x)))
          return (
            <div key={`${i}-${item.exerciseId}`} className="plan-row">
              <div className="plan-name">
                {ex && <ExerciseThumb exercise={ex} />}
                <span>{ex?.name ?? `#${item.exerciseId}`}</span>
              </div>
              <div className="prescription">
                {ex && <SetsEditor exercise={ex} sets={item.sets} blank={() => blankSet(ex)} onChange={(sets) => setItem({ ...item, sets })} />}
              </div>
              <button
                className="icon-btn"
                title="Remove from workout"
                aria-label={`Remove ${ex?.name ?? 'exercise'}`}
                onClick={() => update(items.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </div>
          )
        })}
      </div>
      <div className="plan-add">
        <ExercisePicker
          onPick={(e) => update([...items, { exerciseId: e.id, notes: null, supersetGroup: null, sets: [blankSet(e), blankSet(e), blankSet(e)] }])}
        />
      </div>
      {save.error && <span className="error">{save.error.message}</span>}
    </div>
  )
}
