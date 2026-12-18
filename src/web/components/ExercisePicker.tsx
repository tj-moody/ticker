import { useState } from 'react'
import type { Exercise } from '../api'
import { useExercises } from '../pages/Exercises'

export function ExercisePicker({ onPick }: { onPick: (e: Exercise) => void }) {
  const { data = [] } = useExercises()
  const [q, setQ] = useState('')
  const s = q.toLowerCase()
  const matches = s ? data.filter((e) => !e.hidden && e.name.toLowerCase().includes(s)).slice(0, 8) : []
  return (
    <div>
      <input placeholder="Add exercise…" value={q} onChange={(e) => setQ(e.target.value)} />
      {matches.length > 0 && (
        <div className="stack" style={{ gap: 2, marginTop: 4 }}>
          {matches.map((e) => (
            <button key={e.id} className="linklike" style={{ textAlign: 'left', fontSize: 14 }} onClick={() => { onPick(e); setQ('') }}>
              {e.name} <span className="dim">· {e.equipment ?? 'body'}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
