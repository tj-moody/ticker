import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { BackButton } from '../components/BackButton'
import { api, today, type ProgramFull, type Workout, type WorkoutListItem } from '../api'
import { addDays, parseDate, scheduledOn } from '../../shared/schedule'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const NEW = 'new'

export default function ProgramDetail() {
  const id = Number(useParams().id)
  const qc = useQueryClient()
  const key = ['program', id]
  const { data: p, error } = useQuery({ queryKey: key, queryFn: () => api.get<ProgramFull>(`/programs/${id}`) })
  const { data: library = [] } = useQuery({ queryKey: ['workouts'], queryFn: () => api.get<WorkoutListItem[]>('/workouts') })
  const refresh = () => {
    qc.invalidateQueries({ queryKey: key })
    qc.invalidateQueries({ queryKey: ['programs'] })
    qc.invalidateQueries({ queryKey: ['workouts'] })
    qc.invalidateQueries({ queryKey: ['calendar'] })
  }
  const setActive = useMutation({ mutationFn: (active: boolean) => api.put(`/programs/${id}/active`, { active }), onSuccess: refresh })
  const navigate = useNavigate()
  const remove = useMutation({
    mutationFn: () => api.del(`/programs/${id}`),
    onSuccess: () => {
      refresh()
      navigate('/programs')
    },
  })

  if (error) return <p className="error">{error.message}</p>
  if (!p) return <p className="dim">Loading…</p>
  return (
    <section className="stack">
      <BackButton fallback="/programs" />
      <div className="row">
        <h2 style={{ margin: 0 }}>{p.name}</h2>
        <button
          className={`chip small${p.active ? ' selected' : ''}`}
          onClick={() => setActive.mutate(!p.active)}
          disabled={setActive.isPending}
          title={p.active ? 'Showing on your calendar; click to turn off' : 'Put this schedule on your calendar'}
        >
          {p.active ? '● Active' : 'Activate'}
        </button>
        <span style={{ marginLeft: 'auto' }} />
        <ExportButtons programId={p.id} name={p.name} />
        <button
          className="ghost danger"
          onClick={() => confirm(`Delete ${p.name}? Its workouts stay in your library, and past logs are kept.`) && remove.mutate()}
          disabled={remove.isPending}
        >
          Delete
        </button>
      </div>
      {remove.error && <p className="error">{remove.error.message}</p>}
      <h4>Schedule</h4>
      <ScheduleEditor key={p.id + p.scheduleKind + JSON.stringify(p.slots)} program={p} library={library} onSaved={refresh} />
      <h4>Workouts</h4>
      {p.workouts.length ? (
        <div className="list">
          {p.workouts.map((w) => {
            const others = library.find((l) => l.id === w.id)?.programs.filter((x) => x.id !== p.id) ?? []
            return (
              <Link key={w.id} to={`/workouts/${w.id}`} className="list-row">
                <span className="list-main">
                  <span className="list-title">{w.name}</span>
                  <span className="dim small-text">
                    {library.find((l) => l.id === w.id)?.exerciseCount ?? 0} exercises
                    {others.length > 0 && ` · also in ${others.map((o) => o.name).join(', ')}`}
                  </span>
                </span>
                <span className="dim" aria-hidden>→</span>
              </Link>
            )
          })}
        </div>
      ) : (
        <p className="dim small-text" style={{ margin: 0 }}>Pick workouts in the schedule above; they show up here to edit.</p>
      )}
    </section>
  )
}

function ScheduleEditor({ program, library, onSaved }: { program: ProgramFull; library: WorkoutListItem[]; onSaved: () => void }) {
  const qc = useQueryClient()
  const [kind, setKind] = useState(program.scheduleKind)
  const [anchor, setAnchor] = useState(program.scheduleAnchor ?? today())
  // one workout (or rest) per weekday / cycle day
  const [week, setWeek] = useState<(number | null)[]>(() =>
    WEEKDAYS.map((_, i) => (program.scheduleKind === 'weekly' ? (program.slots.find((s) => s.position === i)?.workoutId ?? null) : null)),
  )
  const [cycle, setCycle] = useState<(number | null)[]>(() => {
    if (program.scheduleKind === 'cycle' && program.slots.length) {
      const len = Math.max(...program.slots.map((s) => s.position)) + 1
      return Array.from({ length: len }, (_, i) => program.slots.find((s) => s.position === i)?.workoutId ?? null)
    }
    return program.workouts.length ? program.workouts.map((w) => w.id) : [null]
  })

  const save = useMutation({
    mutationFn: () =>
      api.put(`/programs/${program.id}/schedule`, {
        kind,
        anchor: kind === 'cycle' ? anchor : null,
        slots: (kind === 'weekly' ? week : cycle).map((workoutId, position) => ({ position, workoutId })),
      }),
    onSuccess: () => {
      setSavedSnap(snapshot())
      onSaved()
    },
  })

  const slots = kind === 'weekly' ? week : cycle
  const snapshot = () => JSON.stringify({ kind, anchor: kind === 'cycle' ? anchor : null, slots })
  const [savedSnap, setSavedSnap] = useState(snapshot) // what's on the server, as this editor sees it
  const dirty = snapshot() !== savedSnap

  // a workout made from a tile: in the library right away, scheduled once saved
  const [made, setMade] = useState<{ id: number; name: string }[]>([])
  const options = [...library.map((w) => ({ id: w.id, name: w.name })), ...made.filter((m) => !library.some((w) => w.id === m.id))]
  const workoutName = (id: number | null) =>
    id == null ? 'Rest' : (options.find((w) => w.id === id)?.name ?? program.workouts.find((w) => w.id === id)?.name ?? '?')
  const create = useMutation({
    mutationFn: (name: string) => api.post<Workout>('/workouts', { name }),
    onSuccess: (w) => {
      setMade([...made, { id: w.id, name: w.name }])
      qc.invalidateQueries({ queryKey: ['workouts'] })
    },
  })
  const pick = (value: string, onChange: (v: number | null) => void) => {
    if (value !== NEW) return onChange(value ? Number(value) : null)
    const name = prompt('New workout name, e.g. Upper A')?.trim()
    if (name) create.mutate(name, { onSuccess: (w) => onChange(w.id) })
  }
  const tile = (label: string, v: number | null, onChange: (v: number | null) => void, onRemove?: () => void) => (
    <div className={`slot${v == null ? ' rest' : ''}`} key={label}>
      <span className="slot-label">{label}</span>
      <select value={v ?? ''} onChange={(e) => pick(e.target.value, onChange)} aria-label={label}>
        <option value="">Rest</option>
        {options.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        <option value={NEW}>+ New workout…</option>
      </select>
      {onRemove && (
        <button className="slot-remove" title="Remove this day from the cycle" aria-label={`Remove ${label}`} onClick={onRemove}>×</button>
      )}
    </div>
  )

  // what the next week actually looks like with the unsaved settings
  const start = today()
  const preview = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i)
    const id = scheduledOn(date, { kind, anchor: kind === 'cycle' ? anchor : null, slots: slots.map((workoutId, position) => ({ position, workoutId })) })
    const wd = WEEKDAYS[new Date(parseDate(date)).getUTCDay()]
    return { date, wd: i === 0 ? 'Today' : wd, name: workoutName(id), rest: id == null }
  })

  return (
    <div className="card stack">
      <div className="segmented" role="tablist">
        <button role="tab" aria-selected={kind === 'weekly'} className={kind === 'weekly' ? 'on' : ''} onClick={() => setKind('weekly')}>Weekly</button>
        <button role="tab" aria-selected={kind === 'cycle'} className={kind === 'cycle' ? 'on' : ''} onClick={() => setKind('cycle')}>Repeating cycle</button>
      </div>
      {kind === 'weekly' ? (
        <div className="slot-grid">{WEEKDAYS.map((w, i) => tile(w, week[i], (v) => setWeek(week.map((x, j) => (j === i ? v : x)))))}</div>
      ) : (
        <>
          <div className="slot-grid">
            {cycle.map((v, i) =>
              tile(
                `Day ${i + 1}`,
                v,
                (nv) => setCycle(cycle.map((x, j) => (j === i ? nv : x))),
                cycle.length > 1 ? () => setCycle(cycle.filter((_, j) => j !== i)) : undefined,
              ),
            )}
            <button className="slot slot-add" onClick={() => setCycle([...cycle, null])} title="Add a day to the cycle">+ day</button>
          </div>
          <div className="row dim small-text">
            <span>Day 1 falls on</span>
            <input type="date" value={anchor} onChange={(e) => setAnchor(e.target.value)} />
            <span>· repeats every {cycle.length} day{cycle.length === 1 ? '' : 's'}</span>
          </div>
        </>
      )}
      <div className="dim small-text preview-caption">Next 7 days{dirty ? ' (with unsaved changes)' : ''}, before any calendar changes</div>
      <div className="week-preview" aria-label="Next 7 days">
        {preview.map((p) => (
          <div key={p.date} className={p.rest ? 'rest' : ''}>
            <span className="slot-label">{p.wd}</span>
            <span>{p.name}</span>
          </div>
        ))}
      </div>
      <div className="row">
        {dirty ? (
          <button className="chip primary" onClick={() => save.mutate()} disabled={save.isPending}>Save schedule</button>
        ) : (
          <span className="dim small-text">{save.isSuccess ? 'Saved' : 'No unsaved changes'}</span>
        )}
        {(save.error ?? create.error) && <span className="error">{(save.error ?? create.error)!.message}</span>}
      </div>
    </div>
  )
}

function ExportButtons({ programId, name }: { programId: number; name: string }) {
  const [copied, setCopied] = useState(false)
  const fetchJson = async () => JSON.stringify(await api.get(`/programs/${programId}/export`), null, 2)
  return (
    <>
      <button
        className="ghost"
        onClick={async () => {
          const blob = new Blob([await fetchJson()], { type: 'application/json' })
          const a = document.createElement('a')
          a.href = URL.createObjectURL(blob)
          a.download = `${name.replace(/[^\w.-]+/g, '_')}.ticker.json`
          a.click()
          URL.revokeObjectURL(a.href)
        }}
      >
        Export
      </button>
      <button
        className="ghost"
        onClick={async () => {
          await navigator.clipboard.writeText(await fetchJson())
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? 'Copied' : 'Copy JSON'}
      </button>
    </>
  )
}
