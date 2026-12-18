import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { api, type Exercise } from '../api'

const METRICS = [
  ['tracksWeight', 'weight'],
  ['tracksReps', 'reps'],
  ['tracksTime', 'time'],
  ['tracksDistance', 'distance'],
] as const

export const metricLabel = (e: Exercise) =>
  METRICS.filter(([k]) => e[k]).map(([, l]) => l).join(' + ') || '—'

export function useExercises() {
  return useQuery({ queryKey: ['exercises'], queryFn: () => api.get<Exercise[]>('/exercises'), staleTime: 5 * 60_000 })
}

export default function Exercises() {
  const { data = [], isLoading, error } = useExercises()
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)

  const filtered = useMemo(() => {
    const s = search.toLowerCase()
    return data.filter(
      (e) => !s || e.name.toLowerCase().includes(s) || e.primaryMuscles.some((m) => m.includes(s)) || e.equipment?.includes(s),
    )
  }, [data, search])

  if (error) return <p className="error">{error.message}</p>
  return (
    <section className="stack">
      <div className="row">
        <input placeholder="Search name, muscle, equipment" value={search} onChange={(e) => setSearch(e.target.value)} style={{ flex: 1 }} />
        <button className="chip" onClick={() => setCreating(true)}>New exercise</button>
        <span className="dim">{filtered.length}</span>
      </div>
      {creating && <ExerciseForm onDone={() => setCreating(false)} />}
      {isLoading ? (
        <p className="dim">Loading…</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Muscles</th>
              <th>Equipment</th>
              <th>Tracks</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((e) => (
              <ExerciseRow key={e.id} e={e} open={selected === e.id} onToggle={() => setSelected(selected === e.id ? null : e.id)} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

function ExerciseRow({ e, open, onToggle }: { e: Exercise; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className="clickable" onClick={onToggle}>
        <td>
          {e.name} {e.userId != null && <span className="dim">· custom</span>}
        </td>
        <td className="dim">{e.primaryMuscles.join(', ')}</td>
        <td className="dim">{e.equipment}</td>
        <td className="dim">
          {metricLabel(e)}
          {e.perSideDefault && ' /side'}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={4} style={{ background: 'var(--foldout-bg)' }}>
            <ExerciseForm exercise={e} onDone={onToggle} />
          </td>
        </tr>
      )}
    </>
  )
}

function ExerciseForm({ exercise, onDone }: { exercise?: Exercise; onDone: () => void }) {
  const qc = useQueryClient()
  const builtin = exercise != null && exercise.userId == null
  const [form, setForm] = useState<Partial<Exercise>>(
    exercise ?? { name: '', tracksWeight: true, tracksReps: true, tracksTime: false, tracksDistance: false, perSideDefault: false, longDistance: false },
  )
  const save = useMutation({
    mutationFn: async () => {
      if (!exercise) return api.post('/exercises', form)
      if (builtin) {
        // built-ins are shared; customize a personal copy
        const copy = await api.post<Exercise>(`/exercises/${exercise.id}/fork`)
        return api.patch(`/exercises/${copy.id}`, form)
      }
      return api.patch(`/exercises/${exercise.id}`, form)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['exercises'] })
      onDone()
    },
  })

  return (
    <div className="stack" style={{ padding: '8px 0' }}>
      <div className="row">
        <input value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Name" style={{ flex: 1 }} />
      </div>
      <div className="row">
        {METRICS.map(([k, label]) => (
          <button key={k} className={`chip${form[k] ? ' selected' : ''}`} onClick={() => setForm({ ...form, [k]: !form[k] })}>
            {label}
          </button>
        ))}
        <button className={`chip${form.perSideDefault ? ' selected' : ''}`} onClick={() => setForm({ ...form, perSideDefault: !form.perSideDefault })}>
          per side
        </button>
        {form.tracksDistance && (
          <button
            className={`chip${form.longDistance ? ' selected' : ''}`}
            onClick={() => setForm({ ...form, longDistance: !form.longDistance })}
            title="Show distance in km/mi instead of m/yd"
          >
            long distance
          </button>
        )}
      </div>
      {exercise && exercise.instructions.length > 0 && (
        <ol className="dim" style={{ margin: 0, paddingLeft: '1.25rem' }}>
          {exercise.instructions.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
      )}
      <div className="row">
        <button className="chip" onClick={() => save.mutate()} disabled={save.isPending}>
          {builtin ? 'Save as custom copy' : 'Save'}
        </button>
        <button className="ghost" onClick={onDone}>Cancel</button>
        {save.error && <span className="error">{save.error.message}</span>}
      </div>
    </div>
  )
}
