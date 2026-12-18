import { useState } from 'react'
import type { Exercise, SetValues } from '../api'
import { SetInputs } from './SetInputs'

const same = (a: SetValues, b: SetValues) =>
  a.reps === b.reps &&
  a.weight === b.weight &&
  a.durationSec === b.durationSec &&
  a.distanceM === b.distanceM &&
  a.perSide === b.perSide &&
  a.rpe === b.rpe

/**
 * Compact "3 sets × [8 reps] [60 kg]" editor while all sets are identical;
 * "per set" expands to one row per set. Opens expanded if sets already differ.
 */
export function SetsEditor<T extends SetValues>({
  exercise,
  sets,
  onChange,
  blank,
}: {
  exercise: Exercise
  sets: T[]
  onChange: (sets: T[]) => void
  blank: () => T
}) {
  const uniform = sets.every((s) => same(s, sets[0]))
  const [expanded, setExpanded] = useState(!uniform)
  const template = sets[0] ?? blank()

  if (!expanded) {
    const setCount = (n: number) => {
      const count = Math.max(1, Math.min(50, n || 1))
      onChange(Array.from({ length: count }, () => ({ ...template })))
    }
    return (
      <div className="row">
        <input className="num" type="number" min="1" value={sets.length} onChange={(e) => setCount(Number(e.target.value))} />
        <span className="dim">sets ×</span>
        <SetInputs mode="plan" exercise={exercise} value={template} onChange={(v) => onChange(sets.map(() => ({ ...template, ...v })))} />
        <button className="linklike" onClick={() => setExpanded(true)}>per set</button>
      </div>
    )
  }

  return (
    <div className="stack" style={{ gap: 4 }}>
      {sets.map((s, j) => (
        <div className="row" key={j}>
          <span className="dim" style={{ width: '1.5em' }}>{j + 1}</span>
          <SetInputs mode="plan" exercise={exercise} value={s} onChange={(v) => onChange(sets.map((x, k) => (k === j ? { ...x, ...v } : x)))} />
          <button className="linklike" onClick={() => onChange(sets.filter((_, k) => k !== j))}>×</button>
        </div>
      ))}
      <div className="row">
        <button className="linklike" onClick={() => onChange([...sets, { ...(sets.at(-1) ?? blank()) }])}>+ set</button>
        {uniform && sets.length > 0 && (
          <button className="linklike" onClick={() => setExpanded(false)}>collapse</button>
        )}
      </div>
    </div>
  )
}
