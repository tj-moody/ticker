import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { api, type Program, type Workout, type WorkoutListItem } from '../api'

export default function Programs() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { data = [], isLoading } = useQuery({ queryKey: ['programs'], queryFn: () => api.get<Program[]>('/programs') })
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
  const importProgram = useMutation({
    mutationFn: (text: string) => {
      let body: unknown
      try { body = JSON.parse(text) } catch { throw new Error('not valid JSON') }
      return api.post<Program>('/programs/import', body)
    },
    onSuccess: (p) => {
      setPasting(false)
      setPasted('')
      invalidate()
      qc.invalidateQueries({ queryKey: ['exercises'] })
      navigate(`/programs/${p.id}`)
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

  return (
    <section className="stack">
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate() }}>
        <h4 style={{ margin: 0 }}>Programs</h4>
        <input placeholder="New program name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="chip" type="submit">Create</button>
        <span style={{ marginLeft: 'auto' }} />
        <button type="button" className="ghost" onClick={() => fileInput.current?.click()}>Import file</button>
        <button type="button" className="ghost" onClick={() => setPasting(!pasting)}>Paste JSON</button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) importProgram.mutate(await f.text())
          }}
        />
      </form>
      {pasting && (
        <div className="stack" style={{ gap: 6 }}>
          <textarea rows={8} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste an exported program" style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }} />
          <div className="row">
            <button className="chip" onClick={() => importProgram.mutate(pasted)} disabled={!pasted.trim()}>Import</button>
          </div>
        </div>
      )}
      {importProgram.error && <p className="error">Import failed: {importProgram.error.message}</p>}
      {isLoading ? (
        <p className="dim">Loading…</p>
      ) : data.length === 0 ? (
        <p className="dim">No programs yet.</p>
      ) : (
        <table>
          <thead>
            <tr><th>Name</th><th>Schedule</th><th>Active</th><th /></tr>
          </thead>
          <tbody>
            {data.map((p) => (
              <tr key={p.id} className="clickable" onClick={() => navigate(`/programs/${p.id}`)}>
                <td>{p.name}</td>
                <td className="dim">{p.scheduleKind === 'cycle' ? 'repeating cycle' : 'weekly'}</td>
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
        <h4 style={{ margin: 0 }}>Workouts</h4>
        <input placeholder="New workout, e.g. Upper A" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="chip" type="submit" disabled={!name.trim()}>Create</button>
      </form>
      {create.error && <p className="error">{create.error.message}</p>}
      {isLoading ? null : data.length === 0 ? (
        <p className="dim">No workouts yet. Make one here or from a program's schedule.</p>
      ) : (
        <div className="list">
          {data.map((w) => (
            <button key={w.id} className="list-row" onClick={() => navigate(`/workouts/${w.id}`)}>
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
          ))}
        </div>
      )}
    </>
  )
}
