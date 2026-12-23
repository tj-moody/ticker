import { useMemo, useState } from 'react'
import type { Exercise } from '../api'
import { useExercises, useLogged } from '../pages/Exercises'
import { searchExercises } from '../search'
import { ExerciseThumb } from './ExerciseImages'

export function ExercisePicker({ onPick }: { onPick: (e: Exercise) => void }) {
  const { data = [] } = useExercises()
  const { data: logged = [] } = useLogged()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const s = q.trim()
  const matches = useMemo(() => {
    if (!open) return []
    const visible = data.filter((e) => !e.hidden)
    if (s) return searchExercises(visible, s, new Map(logged.map((l) => [l.id, l.sessions]))).slice(0, 8)
    // nothing typed yet: what you did lately
    const byId = new Map(visible.map((e) => [e.id, e]))
    return logged.flatMap((l) => byId.get(l.id) ?? []).slice(0, 6)
  }, [data, logged, s, open])
  const pick = (e: Exercise) => {
    onPick(e)
    setQ('')
    setOpen(false)
  }
  return (
    <div className="picker">
      <input
        type="search"
        placeholder="Add an exercise"
        aria-label="Add an exercise"
        value={q}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false)
          if (e.key !== 'Enter') return
          e.preventDefault()
          if (s && matches[0]) pick(matches[0])
        }}
      />
      {!s && matches.length > 0 && <span className="dim small-text">Recent</span>}
      {matches.length > 0 && (
        <div className="list">
          {matches.map((e) => (
            <button key={e.id} type="button" className="list-row" onClick={() => pick(e)}>
              {e.images.length ? <ExerciseThumb exercise={e} /> : <span className="ex-thumb" aria-hidden />}
              <span className="list-main">
                <span className="list-title">{e.name}</span>
                <span className="dim small-text">{[...e.primaryMuscles, e.equipment].filter(Boolean).join(', ')}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {s && !matches.length && <p className="dim small-text">No exercise matches “{s}”. You can create it on the Exercises page.</p>}
    </div>
  )
}
