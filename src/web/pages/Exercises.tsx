import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { api, type Exercise, type LogFull } from '../api'
import { searchExercises } from '../search'
import { usePrefs } from '../units'
import { ExerciseHowTo, ExerciseThumb } from '../components/ExerciseImages'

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

/** Exercises you've logged, most recent first. */
export function useLogged() {
  return useQuery({
    queryKey: ['exercises', 'logged'],
    queryFn: () => api.get<{ id: number; lastDate: string; sessions: number }[]>('/exercises/logged'),
  })
}

/** Distinct values of a field, most common first, for the filter menus. */
function common(values: (string | null)[]) {
  const n = new Map<string, number>()
  for (const v of values) if (v) n.set(v, (n.get(v) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1]).map(([v]) => v)
}

function FilterMenu({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <label className={`add-menu small${value ? ' on' : ''}`}>
      {value ? value[0].toUpperCase() + value.slice(1) : label} <span className="caret" aria-hidden />
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        <option value="">Any {label.toLowerCase()}</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  )
}

export default function Exercises() {
  const { data = [], isLoading, error } = useExercises()
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const [view, setView] = useState<'all' | 'used' | 'hidden'>('all')
  const [muscle, setMuscle] = useState('')
  const [equipment, setEquipment] = useState('')
  const { data: logged = [] } = useLogged()
  const muscles = useMemo(() => common(data.flatMap((e) => e.primaryMuscles)), [data])
  const kinds = useMemo(() => common(data.map((e) => e.equipment)), [data])
  const sessions = useMemo(() => new Map(logged.map((l) => [l.id, l.sessions])), [logged])
  const hiddenCount = data.filter((e) => e.hidden).length

  const filtered = useMemo(
    () =>
      searchExercises(
        data.filter(
          (e) =>
            (view === 'hidden' ? e.hidden : !e.hidden) &&
            (view !== 'used' || sessions.has(e.id) || e.userId != null) &&
            (!muscle || e.primaryMuscles.includes(muscle)) &&
            (!equipment || e.equipment === equipment),
        ),
        search,
        sessions,
      ),
    [data, search, view, sessions, muscle, equipment],
  )

  if (error) return <p className="error">{error.message}</p>
  return (
    <section className="stack">
      <div className="row page-head">
        <h1>Exercises</h1>
        <button className="chip" onClick={() => setCreating(true)}>New exercise</button>
      </div>
      <div className="row">
        <input type="search" aria-label="Search exercises" placeholder="Try “db row” or “hamstrings”" value={search} onChange={(e) => setSearch(e.target.value)} style={{ flex: 1 }} />
      </div>
      <div className="row">
        {(
          [
            ['all', 'All'],
            ['used', 'Mine', 'Logged or created by you'],
            ['hidden', `Hidden${hiddenCount ? ` (${hiddenCount})` : ''}`],
          ] as const
        ).map(([v, label, title]) => (
          <button key={v} className={`chip small${view === v ? ' selected' : ''}`} onClick={() => setView(v)} title={title}>
            {label}
          </button>
        ))}
        <FilterMenu label="Muscle" value={muscle} options={muscles} onChange={setMuscle} />
        <FilterMenu label="Equipment" value={equipment} options={kinds} onChange={setEquipment} />
        <span className="dim small-text push">{filtered.length} exercise{filtered.length === 1 ? '' : 's'}</span>
      </div>
      {creating && <ExerciseForm onDone={() => setCreating(false)} />}
      {isLoading ? (
        <p className="dim">Loading…</p>
      ) : (
        <div className="list exercise-list">
          {filtered.map((e) => (
            <ExerciseRow key={e.id} e={e} open={selected === e.id} onToggle={() => setSelected(selected === e.id ? null : e.id)} />
          ))}
          {!filtered.length && <p className="dim">Nothing matches. Try fewer words or clear a filter.</p>}
        </div>
      )}
    </section>
  )
}

function ExerciseRow({ e, open, onToggle }: { e: Exercise; open: boolean; onToggle: () => void }) {
  return (
    <div className="exercise-row">
      <button className="list-row" aria-expanded={open} onClick={onToggle}>
        {e.images.length ? <ExerciseThumb exercise={e} /> : <span className="ex-thumb" aria-hidden />}
        <span className="list-main">
          <span className="list-title">{e.name}</span>
          <span className="dim small-text list-title">{[...e.primaryMuscles, e.equipment, e.userId != null && 'custom'].filter(Boolean).join(', ')}</span>
        </span>
        <span className="dim small-text exercise-metrics">
          {metricLabel(e)}
          {e.perSideDefault && ', each side'}
        </span>
      </button>
      {open && (
        <div className="foldout">
          <ExerciseForm exercise={e} onDone={onToggle} />
        </div>
      )}
    </div>
  )
}

/**
 * New exercise: fill in, then Create.
 * Existing exercise you can edit (your own; built-ins only as admin): every
 * change saves immediately (name on blur / Enter). Otherwise read-only, but hideable.
 */
export function ExerciseForm({ exercise, onDone }: { exercise?: Exercise; onDone: () => void }) {
  const qc = useQueryClient()
  const builtin = exercise != null && exercise.userId == null
  const isAdmin = usePrefs().data?.isAdmin ?? false
  const canEdit = !builtin || isAdmin
  // New exercise: edited locally until Create. Existing exercise: the chips read
  // straight from the query cache, updated optimistically on click, so there's
  // one copy of the values and nothing to fall out of sync (no flicker).
  const [form, setForm] = useState<Partial<Exercise>>(
    exercise ?? { name: '', tracksWeight: true, tracksReps: true, tracksTime: false, tracksDistance: false, perSideDefault: false, longDistance: false },
  )
  const v: Partial<Exercise> = exercise ?? form
  const [name, setName] = useState(exercise?.name ?? '') // typed name, saved on blur / Enter

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['exercises'] })
    qc.invalidateQueries({ queryKey: ['log'] }) // open logs show the exercise too
  }
  const done = () => {
    refresh()
    onDone()
  }
  /** Write a change into every cached copy of this exercise, and stop in-flight reloads from overwriting it. */
  const applyLocally = (p: Partial<Exercise>) => {
    const id = exercise!.id
    void qc.cancelQueries({ queryKey: ['exercises'] })
    void qc.cancelQueries({ queryKey: ['log'] })
    qc.setQueryData<Exercise[]>(['exercises'], (list) => list?.map((e) => (e.id === id ? { ...e, ...p } : e)))
    qc.setQueriesData<LogFull>({ queryKey: ['log'] }, (w) =>
      w?.exercises
        ? { ...w, exercises: w.exercises.map((we) => (we.exercise.id === id ? { ...we, exercise: { ...we.exercise, ...p } } : we)) }
        : w,
    )
  }
  const patchKey = ['exercise-patch', exercise?.id]
  const patch = useMutation({
    mutationKey: patchKey,
    mutationFn: (p: Partial<Exercise>) => api.patch(`/exercises/${exercise!.id}`, p),
    onMutate: applyLocally,
    // reload once the last of a burst of clicks has saved (or one failed, to show the real values again)
    onSettled: () => {
      if (qc.isMutating({ mutationKey: patchKey }) <= 1) refresh()
    },
  })
  const create = useMutation({ mutationFn: () => api.post('/exercises', form), onSuccess: done })
  const hide = useMutation({
    mutationFn: (hidden: boolean) => api.put(`/exercises/${exercise!.id}/hidden`, { hidden }),
    onMutate: (hidden) => applyLocally({ hidden }),
    onSettled: refresh,
  })
  const remove = useMutation({ mutationFn: () => api.del(`/exercises/${exercise!.id}`), onSuccess: done })
  const err = [create, patch, hide, remove].find((m) => m.error)?.error

  const update = (p: Partial<Exercise>) => {
    if (!canEdit) return
    if (exercise) patch.mutate(p)
    else setForm({ ...form, ...p })
  }
  const saveName = () => {
    if (!exercise) return
    const trimmed = name.trim()
    if (!trimmed) return setName(exercise.name) // never save a blank name
    if (trimmed !== exercise.name) patch.mutate({ name: trimmed })
  }

  return (
    <div className="stack" style={{ padding: '8px 0' }}>
      <div className="row">
        <input
          value={exercise ? name : (form.name ?? '')}
          onChange={(e) => (exercise ? setName(e.target.value) : setForm({ ...form, name: e.target.value }))}
          onBlur={saveName}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          placeholder="Name"
          readOnly={!canEdit}
          style={{ flex: 1 }}
        />
      </div>
      <div className="row">
        {METRICS.map(([k, label]) => (
          <button key={k} className={`chip${v[k] ? ' selected' : ''}`} disabled={!canEdit} onClick={() => update({ [k]: !v[k] })}>
            {label}
          </button>
        ))}
        <button className={`chip${v.perSideDefault ? ' selected' : ''}`} disabled={!canEdit} onClick={() => update({ perSideDefault: !v.perSideDefault })}>
          per side
        </button>
        {v.tracksDistance && (
          <button
            className={`chip${v.longDistance ? ' selected' : ''}`}
            disabled={!canEdit}
            onClick={() => update({ longDistance: !v.longDistance })}
            title="Show distance in km/mi instead of m/yd"
          >
            long distance
          </button>
        )}
      </div>
      {exercise && <ExerciseHowTo exercise={exercise} />}
      <div className="row">
        {exercise ? (
          <>
            <button className="ghost" onClick={onDone}>Close</button>
            <span className="dim small-text">
              {!canEdit
                ? 'Built-in exercise: read-only'
                : patch.isPending
                  ? 'Saving…'
                  : builtin
                    ? 'Admin: changes save automatically, for everyone'
                    : 'Changes save automatically'}
            </span>
          </>
        ) : (
          <>
            <button className="chip primary" onClick={() => create.mutate()} disabled={create.isPending || !form.name?.trim()}>Create</button>
            <button className="ghost" onClick={onDone}>Cancel</button>
          </>
        )}
        <span style={{ marginLeft: 'auto' }} />
        {exercise && (
          <button className="linklike" onClick={() => hide.mutate(!exercise.hidden)} title="Hidden exercises don't appear when adding exercises">
            {exercise.hidden ? 'unhide' : 'hide'}
          </button>
        )}
        {exercise && !builtin && (
          <button
            className="linklike danger"
            onClick={() => confirm(`Delete ${exercise.name}? Past workouts that used it keep their sets.`) && remove.mutate()}
          >
            delete
          </button>
        )}
        {err && <span className="error">{err.message}</span>}
      </div>
    </div>
  )
}
