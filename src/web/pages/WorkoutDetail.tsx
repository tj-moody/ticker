import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { BackButton } from '../components/BackButton'
import { api, today, type Exercise, type SetValues, type Workout } from '../api'
import { ExercisePicker } from '../components/ExercisePicker'
import { ExerciseTip } from '../components/ExerciseTip'
import { ProgressSwitch } from '../components/ProgressSwitch'
import { PlayButton } from '../components/PlayButton'
import { SetsEditor } from '../components/SetsEditor'
import { useStartLog } from '../startLog'
import { useExercises } from './Exercises'

// One workout from the library. It's shared: every program that schedules it
// sees edits made here. "Copy" makes a separate variant.

type DraftItem = { exerciseId: number; notes: string | null; supersetGroup: number | null; progress: boolean; sets: SetValues[] }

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
        <h1
          className="editable-title"
          title="Rename"
          onClick={() => {
            const name = prompt('Rename workout', w.name)?.trim()
            if (name && name !== w.name) rename.mutate(name)
          }}
        >
          {w.name}
        </h1>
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
      {w.notes?.trim() && <p className="prose">{w.notes.trim()}</p>}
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
            {w.programs.length > 1 && '. Changes here show up in each.'}
          </>
        ) : (
          'Not scheduled in any program'
        )}
      </div>
      <PlayButton verb="Start" name="this workout" onStart={() => start.mutate({ workoutId: w.id, programId: null })} disabled={start.isPending} />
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
      progress: e.progress,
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
      {items.length > 0 && (
        <>
          <p className="dim small-text plan-hint">Progress over time compares each set with last time. Turn it off for things you're keeping up, not building up, like holds and rehab.</p>
          <div className="plan-row plan-head">
            <span>Progress over time</span>
            <ProgressSwitch
              bare
              label="Progress over time, all exercises"
              on={items.every((x) => x.progress) || (items.some((x) => x.progress) && 'mixed')}
              onChange={(progress) => update(items.map((x) => ({ ...x, progress })))}
            />
          </div>
        </>
      )}
      <div className="plan-list">
        {items.length === 0 && <p className="dim small-text" style={{ margin: 0 }}>No exercises yet.</p>}
        {items.map((item, i) => {
          const ex = byId.get(item.exerciseId)
          const setItem = (it: DraftItem) => update(items.map((x, j) => (j === i ? it : x)))
          return (
            <div key={`${i}-${item.exerciseId}`} className="plan-row">
              <div className="plan-name">
                {ex ? <ExerciseTip exercise={ex} notes={item.notes} /> : <span>{`#${item.exerciseId}`}</span>}
              </div>
              <div className="prescription">
                {ex && <SetsEditor exercise={ex} sets={item.sets} blank={() => blankSet(ex)} onChange={(sets) => setItem({ ...item, sets })} />}
              </div>
              <ProgressSwitch
                bare
                label={`Progress over time, ${ex?.name ?? 'exercise'}`}
                on={item.progress}
                onChange={(progress) => setItem({ ...item, progress })}
              />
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
          onPick={(e) => update([...items, { exerciseId: e.id, notes: null, supersetGroup: null, progress: true, sets: [blankSet(e), blankSet(e), blankSet(e)] }])}
        />
      </div>
      {save.error && <span className="error">{save.error.message}</span>}
    </div>
  )
}
