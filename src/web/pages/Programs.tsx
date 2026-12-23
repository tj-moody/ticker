import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { api, type Program, type ProgramListItem, type Workout, type WorkoutListItem } from '../api'

/** Delete each id in turn; returns the failures (e.g. a workout still scheduled). */
async function deleteAll(path: string, items: { id: number; name: string }[]) {
  const failed: string[] = []
  for (const it of items) {
    try { await api.del(`${path}/${it.id}`) } catch (e) { failed.push(`${it.name}: ${(e as Error).message}`) }
  }
  return failed
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** One line saying when a program trains, e.g. "Mon, Wed, Fri (3 workouts)" or "4-day cycle, 3 training". */
function scheduleSummary(p: ProgramListItem): string {
  const training = p.slots.filter((s) => s.workoutId != null)
  if (!training.length) return 'Nothing scheduled'
  const distinct = new Set(training.map((s) => s.workoutId)).size
  const count = `${distinct} workout${distinct === 1 ? '' : 's'}`
  if (p.scheduleKind === 'cycle') {
    const len = p.slots.reduce((m, s) => Math.max(m, s.position + 1), 0)
    return `${len}-day cycle, ${training.length} training (${count})`
  }
  if (training.length === 7) return `Every day (${count})`
  // Monday first, Sunday last
  const days = training.map((s) => s.position).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
  return `${days.map((d) => DAY_NAMES[d]).join(', ')} (${count})`
}

/** Replaces a list's heading actions while picking rows to delete. */
function SelectionBar({ count, total, noun, onAll, onDelete, onClose, busy }: { count: number; total: number; noun: string; onAll: () => void; onDelete: () => void; onClose: () => void; busy: boolean }) {
  return (
    <div className="row selection-bar">
      <span className="dim">{count ? `${count} ${noun}${count === 1 ? '' : 's'}` : `Pick ${noun}s`}</span>
      <button type="button" className="ghost" onClick={onAll}>{count === total ? 'Select none' : 'Select all'}</button>
      <button type="button" className="chip danger" onClick={onDelete} disabled={busy || !count}>Delete</button>
      <button type="button" className="ghost" onClick={onClose}>Cancel</button>
    </div>
  )
}

const toggle = (set: Set<number>, id: number) => {
  const next = new Set(set)
  if (!next.delete(id)) next.add(id)
  return next
}

/** The training days of a program's week or cycle, as a row of marks. */
function ScheduleMarks({ p }: { p: ProgramListItem }) {
  const len = p.scheduleKind === 'weekly' ? 7 : p.slots.reduce((m, s) => Math.max(m, s.position + 1), 0)
  if (!len) return null
  return (
    <span className="marks" aria-hidden>
      {Array.from({ length: len }, (_, i) => (
        <i key={i} className={p.slots.some((s) => s.position === i && s.workoutId != null) ? 'on' : ''} />
      ))}
    </span>
  )
}

/** "New program": a button until you need the name field. */
function CreateButton({ label, placeholder, onCreate, busy }: { label: string; placeholder: string; onCreate: (name: string) => void; busy: boolean }) {
  const [name, setName] = useState<string | null>(null)
  if (name == null) return <button type="button" className="chip" onClick={() => setName('')}>{label}</button>
  return (
    <form className="row create-form" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onCreate(name.trim()) }}>
      <input autoFocus placeholder={placeholder} aria-label={placeholder} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setName(null)} />
      <button className="chip primary" type="submit" disabled={busy || !name.trim()}>Create</button>
      <button className="ghost" type="button" onClick={() => setName(null)}>Cancel</button>
    </form>
  )
}

export default function Programs() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { data = [], isLoading } = useQuery({ queryKey: ['programs'], queryFn: () => api.get<ProgramListItem[]>('/programs') })
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['programs'] })
    qc.invalidateQueries({ queryKey: ['workouts'] })
    qc.invalidateQueries({ queryKey: ['calendar'] })
  }

  const create = useMutation({
    mutationFn: (name: string) => api.post<Program>('/programs', { name }),
    onSuccess: (p) => {
      invalidate()
      navigate(`/programs/${p.id}`)
    },
  })
  // Imports one or more program files (or a pasted file, or a pasted JSON array of them) in turn.
  // Each file is its own import: one bad file doesn't stop the rest.
  const [imported, setImported] = useState<string | null>(null)
  const importProgram = useMutation({
    mutationFn: async (texts: { name: string; text: string }[]) => {
      const bodies: { name: string; body: unknown }[] = []
      for (const t of texts) {
        let parsed: unknown
        try { parsed = JSON.parse(t.text) } catch { throw new Error(`${t.name}: not valid JSON`) }
        if (Array.isArray(parsed)) parsed.forEach((b, i) => bodies.push({ name: `${t.name} #${i + 1}`, body: b }))
        else bodies.push({ name: t.name, body: parsed })
      }
      const done: Program[] = []
      const failed: string[] = []
      for (const b of bodies) {
        try { done.push(await api.post<Program>('/programs/import', b.body)) } catch (e) { failed.push(`${b.name}: ${(e as Error).message}`) }
      }
      if (!done.length) throw new Error(failed.join('\n'))
      return { done, failed }
    },
    onSuccess: ({ done, failed }) => {
      setPasting(false)
      setPasted('')
      invalidate()
      qc.invalidateQueries({ queryKey: ['exercises'] })
      if (done.length === 1 && !failed.length) return navigate(`/programs/${done[0].id}`)
      setImported(
        `Imported ${done.map((p) => p.name).join(', ')}.` + (failed.length ? `\nNot imported:\n${failed.join('\n')}` : ''),
      )
    },
  })
  const [pasting, setPasting] = useState(false)
  const [pasted, setPasted] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  const copy = useMutation({ mutationFn: (id: number) => api.post(`/programs/${id}/copy`), onSuccess: invalidate })
  const setActive = useMutation({
    mutationFn: (p: Program) => api.put(`/programs/${p.id}/active`, { active: !p.active }),
    onSuccess: invalidate,
  })
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const stopSelecting = () => {
    setSelecting(false)
    setSelected(new Set())
  }
  const chosen = data.filter((p) => selected.has(p.id))
  const removeMany = useMutation({
    mutationFn: () => deleteAll('/programs', chosen),
    onSuccess: (failed) => {
      stopSelecting()
      invalidate()
      if (failed.length) alert(`Not deleted:\n${failed.join('\n')}`)
    },
  })

  return (
    <section className="stack">
      <div className="row page-head">
        <h1>Programs</h1>
        {selecting ? (
          <SelectionBar
            count={chosen.length}
            total={data.length}
            noun="program"
            busy={removeMany.isPending}
            onAll={() => setSelected(chosen.length === data.length ? new Set() : new Set(data.map((p) => p.id)))}
            onClose={stopSelecting}
            onDelete={() =>
              confirm(`Delete ${chosen.map((p) => p.name).join(', ')}?\n\nTheir workouts stay in your library, and past logs are kept.`) &&
              removeMany.mutate()
            }
          />
        ) : (
          <>
            {data.length > 0 && <button type="button" className="ghost" onClick={() => setSelecting(true)}>Select</button>}
            <CreateButton label="New program" placeholder="Program name" onCreate={(name) => create.mutate(name)} busy={create.isPending} />
          </>
        )}
      </div>
      {create.error && <p className="error">{create.error.message}</p>}
      {isLoading ? (
        <p className="dim">Loading…</p>
      ) : data.length === 0 ? (
        <p className="dim">No programs yet.</p>
      ) : (
        <div className="list">
          {data.map((p) => (
            <div key={p.id} className={`list-item${selected.has(p.id) ? ' is-selected' : ''}${p.active ? ' is-active' : ''}`}>
              {selecting && <input type="checkbox" checked={selected.has(p.id)} onChange={() => setSelected(toggle(selected, p.id))} aria-label={`Select ${p.name}`} />}
              <button className="list-row" onClick={() => (selecting ? setSelected(toggle(selected, p.id)) : navigate(`/programs/${p.id}`))}>
                <span className="list-main">
                  <span className="list-title wrap">{p.name}</span>
                  <span className="dim small-text">{scheduleSummary(p)}</span>
                  {p.description?.trim() && <span className="dim small-text clamp">{p.description.trim()}</span>}
                </span>
                <ScheduleMarks p={p} />
              </button>
              {!selecting && (
                <>
                  <button className="ghost" onClick={() => copy.mutate(p.id)} aria-label={`Copy ${p.name}`} title="Copies the schedule; the workouts stay shared">Copy</button>
                  <label className="switch" title={p.active ? 'On your calendar' : 'Not on your calendar'}>
                    <input type="checkbox" checked={p.active} onChange={() => setActive.mutate(p)} aria-label={`${p.name} active`} />
                    <span aria-hidden />
                  </label>
                </>
              )}
            </div>
          ))}
        </div>
      )}
      {data.length > 1 && <p className="dim small-text" style={{ margin: 0 }}>Every active program shows up on your calendar, so you can run several at once.</p>}
      <div className="row import-row">
        <span className="dim small-text">Have a program file?</span>
        <button type="button" className="chip small" onClick={() => fileInput.current?.click()}>Import files</button>
        <button type="button" className="chip small" onClick={() => setPasting(!pasting)} aria-expanded={pasting}>Paste JSON</button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          multiple
          hidden
          onChange={async (e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            setImported(null)
            if (files.length) importProgram.mutate(await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() }))))
          }}
        />
      </div>
      {pasting && (
        <div className="stack" style={{ gap: 6 }}>
          <textarea rows={8} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste an exported program, or a JSON array of several" style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }} />
          <div className="row">
            <button className="chip" onClick={() => { setImported(null); importProgram.mutate([{ name: 'pasted', text: pasted }]) }} disabled={!pasted.trim()}>Import</button>
          </div>
        </div>
      )}
      {importProgram.error && <p className="error" style={{ whiteSpace: 'pre-line' }}>Import failed: {importProgram.error.message}</p>}
      {imported && <p className="dim small-text" style={{ whiteSpace: 'pre-line', margin: 0 }}>{imported}</p>}
      <WorkoutLibrary />
    </section>
  )
}

function WorkoutLibrary() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { data = [], isLoading } = useQuery({ queryKey: ['workouts'], queryFn: () => api.get<WorkoutListItem[]>('/workouts') })
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const stopSelecting = () => {
    setSelecting(false)
    setSelected(new Set())
  }
  const chosen = data.filter((w) => selected.has(w.id))
  const unused = data.filter((w) => !w.programs.length)
  const removeMany = useMutation({
    mutationFn: () => deleteAll('/workouts', chosen),
    onSuccess: (failed) => {
      stopSelecting()
      qc.invalidateQueries({ queryKey: ['workouts'] })
      if (failed.length) alert(`Not deleted:\n${failed.join('\n')}`)
    },
  })
  const create = useMutation({
    mutationFn: (name: string) => api.post<Workout>('/workouts', { name }),
    onSuccess: (w) => {
      qc.invalidateQueries({ queryKey: ['workouts'] })
      navigate(`/workouts/${w.id}`)
    },
  })
  return (
    <>
      <div className="row page-head">
        <h2>Workouts</h2>
        {selecting ? (
          <>
            {unused.length > 0 && (
              <button type="button" className="ghost" onClick={() => setSelected(new Set(unused.map((w) => w.id)))} title="Select every workout that no program schedules">
                Select unused ({unused.length})
              </button>
            )}
            <SelectionBar
              count={chosen.length}
              total={data.length}
              noun="workout"
              busy={removeMany.isPending}
              onAll={() => setSelected(chosen.length === data.length ? new Set() : new Set(data.map((w) => w.id)))}
              onClose={stopSelecting}
              onDelete={() => {
                const used = chosen.filter((w) => w.programs.length)
                confirm(
                  `Delete ${chosen.map((w) => w.name).join(', ')}?\n\nPast logs keep their sets.` +
                    (used.length ? `\n\nStill scheduled, so they'll be skipped: ${used.map((w) => w.name).join(', ')}` : ''),
                ) && removeMany.mutate()
              }}
            />
          </>
        ) : (
          <>
            {data.length > 0 && <button type="button" className="ghost" onClick={() => setSelecting(true)}>Select</button>}
            <CreateButton label="New workout" placeholder="Workout name, e.g. Upper A" onCreate={(name) => create.mutate(name)} busy={create.isPending} />
          </>
        )}
      </div>
      {create.error && <p className="error">{create.error.message}</p>}
      {isLoading ? null : data.length === 0 ? (
        <p className="dim">No workouts yet. Make one here or from a program's schedule.</p>
      ) : (
        <div className="list">
          {data.map((w) => (
            <div key={w.id} className={`list-item${selected.has(w.id) ? ' is-selected' : ''}`}>
              {selecting && <input type="checkbox" checked={selected.has(w.id)} onChange={() => setSelected(toggle(selected, w.id))} aria-label={`Select ${w.name}`} />}
              <button className="list-row" onClick={() => (selecting ? setSelected(toggle(selected, w.id)) : navigate(`/workouts/${w.id}`))}>
                <span className="list-main">
                  <span className="list-title wrap">{w.name}</span>
                  <span className="dim small-text">{w.programs.length ? `In ${w.programs.map((p) => p.name).join(', ')}` : 'Not scheduled'}</span>
                </span>
                <span className="dim small-text nowrap">{w.exerciseCount} exercise{w.exerciseCount === 1 ? '' : 's'}</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
