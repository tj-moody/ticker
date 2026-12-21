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

/** "N selected · Delete · clear", inline in a row that's already there, so nothing below moves. */
function SelectionBar({ count, noun, onDelete, onClear, busy }: { count: number; noun: string; onDelete: () => void; onClear: () => void; busy: boolean }) {
  if (!count) return null
  return (
    <div className="selection-bar">
      <strong>{count} {noun}{count === 1 ? '' : 's'} selected</strong>
      <button className="chip small danger" onClick={onDelete} disabled={busy}>Delete</button>
      <button className="linklike dim small-text" onClick={onClear}>clear</button>
    </div>
  )
}

const toggle = (set: Set<number>, id: number) => {
  const next = new Set(set)
  if (!next.delete(id)) next.add(id)
  return next
}

export default function Programs() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { data = [], isLoading } = useQuery({ queryKey: ['programs'], queryFn: () => api.get<ProgramListItem[]>('/programs') })
  const [name, setName] = useState('')
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['programs'] })
    qc.invalidateQueries({ queryKey: ['workouts'] })
    qc.invalidateQueries({ queryKey: ['calendar'] })
  }

  const create = useMutation({
    mutationFn: () => api.post<Program>('/programs', { name }),
    onSuccess: (p) => {
      setName('')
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
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const chosen = data.filter((p) => selected.has(p.id))
  const removeMany = useMutation({
    mutationFn: () => deleteAll('/programs', chosen),
    onSuccess: (failed) => {
      setSelected(new Set())
      invalidate()
      if (failed.length) alert(`Not deleted:\n${failed.join('\n')}`)
    },
  })

  return (
    <section className="stack">
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate() }}>
        <h4 style={{ margin: 0 }}>Programs</h4>
        <input placeholder="New program name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="chip" type="submit">Create</button>
        <span style={{ marginLeft: 'auto' }} />
        <button type="button" className="ghost" onClick={() => fileInput.current?.click()}>Import files</button>
        <button type="button" className="ghost" onClick={() => setPasting(!pasting)}>Paste JSON</button>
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
      </form>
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
      {isLoading ? (
        <p className="dim">Loading…</p>
      ) : data.length === 0 ? (
        <p className="dim">No programs yet.</p>
      ) : (
        <>
        <table>
          <thead>
            <tr>
              <th className="select-col">
                <input
                  type="checkbox"
                  aria-label="Select all programs"
                  checked={chosen.length === data.length}
                  ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < data.length }}
                  onChange={() => setSelected(chosen.length === data.length ? new Set() : new Set(data.map((p) => p.id)))}
                />
              </th>
              {/* column names stay (hidden) so widths don't change; the actions sit over them */}
              <th className="name-col">
                <span className={chosen.length ? 'hidden-label' : ''}>Name</span>
                {chosen.length > 0 && (
                  <div className="selection-overlay">
                    <SelectionBar
                    count={chosen.length}
                    noun="program"
                    busy={removeMany.isPending}
                    onClear={() => setSelected(new Set())}
                    onDelete={() =>
                      confirm(`Delete ${chosen.map((p) => p.name).join(', ')}?\n\nTheir workouts stay in your library, and past logs are kept.`) &&
                      removeMany.mutate()
                    }
                  />
                  </div>
                )}
              </th>
              <th><span className={chosen.length ? 'hidden-label' : ''}>Schedule</span></th>
              <th><span className={chosen.length ? 'hidden-label' : ''}>Active</span></th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.map((p) => (
              <tr key={p.id} className={`clickable${selected.has(p.id) ? ' is-selected' : ''}`} onClick={() => navigate(`/programs/${p.id}`)}>
                <td className="select-col" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" checked={selected.has(p.id)} onChange={() => setSelected(toggle(selected, p.id))} aria-label={`Select ${p.name}`} />
                </td>
                <td>{p.name}</td>
                <td className="dim">{scheduleSummary(p)}</td>
                <td onClick={(e) => e.stopPropagation()}>
                  <label className="switch" title={p.active ? 'On your calendar' : 'Not on your calendar'}>
                    <input type="checkbox" checked={p.active} onChange={() => setActive.mutate(p)} aria-label={`${p.name} active`} />
                    <span aria-hidden />
                  </label>
                </td>
                <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                  <button className="ghost" onClick={() => copy.mutate(p.id)} title="Copies the schedule; the workouts stay shared">Copy</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </>
      )}
      {data.length > 1 && <p className="dim small-text" style={{ margin: 0 }}>Every active program shows up on your calendar, so you can run several at once.</p>}
      <WorkoutLibrary />
    </section>
  )
}

function WorkoutLibrary() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { data = [], isLoading } = useQuery({ queryKey: ['workouts'], queryFn: () => api.get<WorkoutListItem[]>('/workouts') })
  const [name, setName] = useState('')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const chosen = data.filter((w) => selected.has(w.id))
  const unused = data.filter((w) => !w.programs.length)
  const removeMany = useMutation({
    mutationFn: () => deleteAll('/workouts', chosen),
    onSuccess: (failed) => {
      setSelected(new Set())
      qc.invalidateQueries({ queryKey: ['workouts'] })
      if (failed.length) alert(`Not deleted:\n${failed.join('\n')}`)
    },
  })
  const create = useMutation({
    mutationFn: () => api.post<Workout>('/workouts', { name }),
    onSuccess: (w) => {
      setName('')
      qc.invalidateQueries({ queryKey: ['workouts'] })
      navigate(`/workouts/${w.id}`)
    },
  })
  return (
    <>
      <form className="row" style={{ marginTop: '1.5rem' }} onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate() }}>
        {data.length > 0 && (
          <input
            type="checkbox"
            className="select-all"
            checked={chosen.length === data.length}
            ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < data.length }}
            onChange={() => setSelected(chosen.length === data.length ? new Set() : new Set(data.map((w) => w.id)))}
            aria-label="Select all workouts"
            title={chosen.length === data.length ? 'Deselect all' : 'Select all'}
          />
        )}
        <h4 style={{ margin: 0 }}>Workouts</h4>
        <input placeholder="New workout, e.g. Upper A" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="chip" type="submit" disabled={!name.trim()}>Create</button>
        <span style={{ marginLeft: 'auto' }} />
        {chosen.length > 0 ? (
        <SelectionBar
          count={chosen.length}
          noun="workout"
          busy={removeMany.isPending}
          onClear={() => setSelected(new Set())}
          onDelete={() => {
            const used = chosen.filter((w) => w.programs.length)
            confirm(
              `Delete ${chosen.map((w) => w.name).join(', ')}?\n\nPast logs keep their sets.` +
                (used.length ? `\n\nStill scheduled, so they'll be skipped: ${used.map((w) => w.name).join(', ')}` : ''),
            ) && removeMany.mutate()
          }}
        />
        ) : unused.length > 0 && (
          <button
            type="button"
            className="ghost"
            onClick={() => setSelected(new Set(unused.map((w) => w.id)))}
            title="Select every workout that no program schedules"
          >
            Select unused ({unused.length})
          </button>
        )}
      </form>
      {create.error && <p className="error">{create.error.message}</p>}
      {isLoading ? null : data.length === 0 ? (
        <p className="dim">No workouts yet. Make one here or from a program's schedule.</p>
      ) : (
        <div className="list">
          {data.map((w) => (
            <div key={w.id} className={`list-row selectable${selected.has(w.id) ? ' is-selected' : ''}`}>
              <input type="checkbox" checked={selected.has(w.id)} onChange={() => setSelected(toggle(selected, w.id))} aria-label={`Select ${w.name}`} />
              <button className="list-row-open" onClick={() => navigate(`/workouts/${w.id}`)}>
                <span className="list-main">
                  <span className="list-title">{w.name}</span>
                  <span className="dim small-text">
                    {[
                      `${w.exerciseCount} exercise${w.exerciseCount === 1 ? '' : 's'}`,
                      w.programs.length ? `in ${w.programs.map((p) => p.name).join(', ')}` : 'not scheduled',
                    ].join(' · ')}
                  </span>
                </span>
                <span className="dim" aria-hidden>→</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
