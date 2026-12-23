import type { Exercise, SetValues } from '../api'
import { fromDisplay, toDisplay, useUnits, type Unit } from '../units'

const num = (s: string) => (s === '' ? null : Number(s))

/** A planned set: whichever metrics the exercise tracks. No weight, which varies session to session. */
export function SetInputs({
  exercise: e,
  value: v,
  onChange,
}: {
  exercise: Exercise
  value: SetValues
  onChange: (v: SetValues) => void
}) {
  const units = useUnits()
  const field = (k: 'reps' | 'durationSec' | 'distanceM', unit: string | Unit, step = '1') => {
    const u = typeof unit === 'string' ? null : unit
    const shown = v[k] == null ? '' : u ? toDisplay(v[k], u) : v[k]
    return (
      <label className="row" style={{ gap: 4 }}>
        <input
          className="num"
          type="number"
          inputMode="decimal"
          step={step}
          min="0"
          value={shown}
          onChange={(ev) => {
            const n = num(ev.target.value)
            onChange({ ...v, [k]: n != null && u ? fromDisplay(n, u) : n })
          }}
        />
        <span className="dim">{u ? u.label : (unit as string)}</span>
      </label>
    )
  }
  return (
    <>
      {e.tracksReps && field('reps', 'reps')}
      {e.tracksDistance && field('distanceM', units.distance(e), 'any')}
      {e.tracksTime && field('durationSec', 's')}
      <button className={`side-toggle${v.perSide ? ' on' : ''}`} aria-pressed={v.perSide} title="Each side (unilateral)" onClick={() => onChange({ ...v, perSide: !v.perSide })}>
        per side
      </button>
    </>
  )
}
