import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { BackButton } from '../components/BackButton'
import { api, type LoggedSet, type SetValues, type LogFull } from '../api'
import { ExercisePicker } from '../components/ExercisePicker'
import { ExerciseHowTo, ExerciseThumb } from '../components/ExerciseImages'
import { RestTimer, fmtDuration, startRest, stopRest, useNow } from '../components/RestTimer'
import { SetInputs } from '../components/SetInputs'
import { toDisplay, usePrefs, useUnits, type Unit } from '../units'
import { ExerciseForm } from './Exercises'

const fmt = (n: number) => String(+n.toFixed(2))
const allSame = <T,>(xs: T[]) => xs.every((x) => x === xs[0])

/** One set's "volume" part without weight: "8", "20 s", "6×20 m". */
function amount(s: SetValues, dist: Unit) {
  const parts: string[] = []
  if (s.reps != null) parts.push(fmt(s.reps))
  if (s.distanceM != null) parts.push(`${toDisplay(s.distanceM, dist)} ${dist.label}`)
  if (s.durationSec != null) parts.push(`${fmt(s.durationSec)} s`)
  return parts.join('×') // tight: "3 × 6×20 m" reads as 3 sets of 6×20 m
}

/**
 * Compact summary of a session's sets, stating shared values once:
 *   3 × 8 @ 100 kg  ·  3 × 8 @ 1 / 2 / 3 kg  ·  8, 8, 7 @ 100 kg
 *   8 @ 100, 6 @ 110 kg  ·  3 × 20 s · per side
 */
function summarize(sets: SetValues[], wu: Unit, dist: Unit) {
  if (!sets.length) return ''
  const amounts = sets.map((s) => amount(s, dist))
  const weights = sets.map((s) => (s.weight == null ? null : toDisplay(s.weight, wu)))
  const L = wu.label
  const hasWeight = weights.some((w) => w != null)
  const side = sets.every((s) => s.perSide) ? ' · per side' : ''

  let body: string
  if (!hasWeight) {
    const repsOnly = sets.every((x) => x.reps != null && x.durationSec == null && x.distanceM == null)
    body = (allSame(amounts) ? `${sets.length} × ${amounts[0]}` : amounts.join(', ')) + (repsOnly ? ' reps' : '')
  } else if (allSame(weights)) {
    const kg = `${fmt(weights[0] ?? 0)} ${L}`
    body = allSame(amounts) ? `${sets.length} × ${amounts[0]} @ ${kg}` : `${amounts.join(', ')} @ ${kg}`
  } else if (allSame(amounts)) {
    body = `${sets.length} × ${amounts[0]} @ ${weights.map((w) => fmt(w ?? 0)).join(' / ')} ${L}`
  } else {
    body = sets.map((_, i) => `${amounts[i]} @ ${fmt(weights[i] ?? 0)}`).join(', ') + ` ${L}`
  }
  return body + side
}

const shortDate = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export default function LogView() {
  const id = Number(useParams().id)
  const qc = useQueryClient()
  const navigate = useNavigate()
  const key = ['log', id]
  const { data: w, error } = useQuery({ queryKey: key, queryFn: () => api.get<LogFull>(`/logs/${id}`) })
  const refetch = () => qc.invalidateQueries({ queryKey: key })
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())
  const now = useNow(1000)
  const units = useUnits()
  const [editing, setEditing] = useState<number | null>(null)
  const [howTo, setHowTo] = useState<number | null>(null)
  const isAdmin = usePrefs().data?.isAdmin ?? false

  const send = (setId: number) => {
    clearTimeout(timers.current.get(setId))
    timers.current.delete(setId)
    const s = qc.getQueryData<LogFull>(key)?.exercises.flatMap((e) => e.sets).find((x) => x.id === setId)
    if (s) api.patch(`/logs/sets/${setId}`, s).catch(refetch)
  }

  // Optimistic local update; typing is debounced, completing a set saves now.
  const patchSet = (setId: number, patch: Partial<LoggedSet>, immediate = false) => {
    qc.setQueryData<LogFull>(key, (old) =>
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

  const addSet = useMutation({ mutationFn: (weId: number) => api.post(`/logs/exercises/${weId}/sets`), onSuccess: refetch })
  const delSet = useMutation({ mutationFn: (setId: number) => api.del(`/logs/sets/${setId}`), onSuccess: refetch })
  const addExercise = useMutation({ mutationFn: (exerciseId: number) => api.post(`/logs/${id}/exercises`, { exerciseId }), onSuccess: refetch })
  const delExercise = useMutation({ mutationFn: (weId: number) => api.del(`/logs/exercises/${weId}`), onSuccess: refetch })
  const finish = useMutation({
    mutationFn: (finished: boolean) => {
      if (finished) stopRest()
      return api.patch(`/logs/${id}`, { finished })
    },
    onSuccess: () => {
      refetch()
      qc.invalidateQueries({ queryKey: ['logs'] })
      qc.invalidateQueries({ queryKey: ['calendar'] })
    },
  })
  const remove = useMutation({
    mutationFn: () => api.del(`/logs/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['logs'] })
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
      <BackButton fallback="/log" />
      <div className="row">
        <h2 style={{ margin: 0 }}>{w.workoutName ?? 'Freestyle'}</h2>
        <span className="dim">{shortDate(w.date)}</span>
        <span className="dim">
          {doneCount}/{all.length} sets{duration != null && ` · ${fmtDuration(duration)}`}
        </span>
        <span style={{ marginLeft: 'auto' }} />
        {w.finishedAt ? (
          <button className="ghost" onClick={() => finish.mutate(false)}>Reopen</button>
        ) : (
          <button className="chip primary" onClick={() => finish.mutate(true)}>Finish</button>
        )}
      </div>
      {all.length > 0 && (
        <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={all.length} aria-valuenow={doneCount}>
          <div className="progress-fill" style={{ width: `${(doneCount / all.length) * 100}%` }} />
        </div>
      )}

      {w.exercises.map((we) => {
        const exDone = we.sets.length > 0 && we.sets.every((s) => s.completed)
        return (
          <div key={we.id} className={`card stack exercise-card${exDone ? ' all-done' : ''}`} style={{ gap: 6 }}>
            <div className="row">
              <ExerciseThumb exercise={we.exercise} onClick={() => setHowTo(howTo === we.id ? null : we.id)} />
              <strong>{we.exercise.name}</strong>
              <span style={{ marginLeft: 'auto' }} />
              {(we.exercise.userId != null || isAdmin) && (
                <button className="linklike" onClick={() => setEditing(editing === we.id ? null : we.id)} title="Fix what this exercise tracks">
                  edit
                </button>
              )}
              <button className="linklike danger" onClick={() => confirm(`Remove ${we.exercise.name}?`) && delExercise.mutate(we.id)}>remove</button>
            </div>
            {howTo === we.id && (
              <div className="foldout" style={{ padding: 10 }}>
                <ExerciseHowTo exercise={we.exercise} />
              </div>
            )}
            {editing === we.id && (
              <div className="foldout">
                <ExerciseForm key={we.exercise.id} exercise={we.exercise} onDone={() => setEditing(null)} />
              </div>
            )}
            {we.previous && (
              <div className="dim small-text">
                Last ({shortDate(we.previous.date)}): {summarize(we.previous.sets, units.weight, units.distance(we.exercise))}
              </div>
            )}
            {we.sets.map((s, i) => (
              <div key={s.id} className={`set-row${s.completed ? ' completed' : ''}`}>
                <button
                  className={`check${s.completed ? ' on' : ''}`}
                  aria-label={s.completed ? 'Mark set not done' : 'Mark set done'}
                  onClick={() => {
                    patchSet(s.id, { completed: !s.completed }, true)
                    if (s.completed) return
                    // no rest after the workout's final set
                    const remaining = all.filter((x) => !x.completed && x.id !== s.id).length
                    if (remaining > 0) startRest()
                    else stopRest()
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
        <button className="ghost danger" onClick={() => confirm('Delete this log? Its sets are lost.') && remove.mutate()}>Delete log</button>
      </div>
      {!w.finishedAt && <RestTimer />}
    </section>
  )
}
