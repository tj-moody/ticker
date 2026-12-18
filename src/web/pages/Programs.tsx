import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { api, type Program } from '../api'

export default function Programs() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { data = [], isLoading } = useQuery({ queryKey: ['programs'], queryFn: () => api.get<Program[]>('/programs') })
  const [name, setName] = useState('')
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['programs'] })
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
  const activate = useMutation({ mutationFn: (id: number) => api.post(`/programs/${id}/activate`), onSuccess: invalidate })

  return (
    <section className="stack">
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate() }}>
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
            <tr><th>Name</th><th>Schedule</th><th /></tr>
          </thead>
          <tbody>
            {data.map((p) => (
              <tr key={p.id} className="clickable" onClick={() => navigate(`/programs/${p.id}`)}>
                <td>
                  {p.name} {p.active && <span className="dim">· current</span>}
                </td>
                <td className="dim">{p.scheduleKind}</td>
                <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                  {!p.active && <button className="ghost" onClick={() => activate.mutate(p.id)}>Make current</button>}
                  <button className="ghost" onClick={() => copy.mutate(p.id)}>Copy</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
