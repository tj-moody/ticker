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
      <div className="row sets-compact">
        <CountInput value={sets.length} onChange={setCount} />
        <span className="dim">×</span>
        <SetInputs mode="plan" exercise={exercise} value={template} onChange={(v) => onChange(sets.map(() => ({ ...template, ...v })))} />
        <button className="linklike dim small-text" onClick={() => setExpanded(true)} title="Different values for each set">vary</button>
      </div>
    )
  }

  return (
    <div className="stack sets-expanded" style={{ gap: 4 }}>
      {sets.map((s, j) => (
        <div className="row" key={j}>
          <span className="dim small-text" style={{ width: '3.2em' }}>Set {j + 1}</span>
          <SetInputs mode="plan" exercise={exercise} value={s} onChange={(v) => onChange(sets.map((x, k) => (k === j ? { ...x, ...v } : x)))} />
          <button className="icon-btn" aria-label={`Remove set ${j + 1}`} onClick={() => onChange(sets.filter((_, k) => k !== j))}>×</button>
        </div>
      ))}
      <div className="row" style={{ gap: 16 }}>
        <button className="add-chip" onClick={() => onChange([...sets, { ...(sets.at(-1) ?? blank()) }])}>+ set</button>
        {uniform && sets.length > 0 && (
          <button className="linklike dim small-text" onClick={() => setExpanded(false)} title="Back to one line for all sets">
            ↑ same for all sets
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * Set count that can be cleared while typing (delete the 1, type 3): the
 * text is local, and only whole numbers 1–50 are applied. Leaving the field
 * empty puts the current count back.
 */
function CountInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null) // null = not editing, show `value`
  return (
    <input
      className="num"
      type="text"
      inputMode="numeric"
      aria-label="Sets"
      value={text ?? String(value)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const t = e.target.value.replace(/\D/g, '').slice(0, 2)
        setText(t)
        const n = Number(t)
        if (t && n >= 1) onChange(Math.min(50, n))
      }}
      onBlur={() => setText(null)}
    />
  )
}
