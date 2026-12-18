import type { Exercise, SetValues } from '../api'
import { fromDisplay, toDisplay, useUnits, type Unit } from '../units'

const num = (s: string) => (s === '' ? null : Number(s))

/**
 * Inputs for whichever metrics the exercise tracks.
 *  mode "plan": no weight (it varies session to session); per-side is a toggle.
 *  mode "log":  weight shown; per-side is fixed by the plan, shown as a label.
 */
export function SetInputs({
  exercise: e,
  value: v,
  onChange,
  mode,
}: {
  exercise: Exercise
  value: SetValues
  onChange: (v: SetValues) => void
  mode: 'plan' | 'log'
}) {
  const units = useUnits()
  const field = (k: 'reps' | 'weight' | 'durationSec' | 'distanceM', unit: string | Unit, step = '1') => {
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
      {mode === 'log' && e.tracksWeight && field('weight', units.weight, 'any')}
      {mode === 'plan' ? (
        <button className={`side-toggle${v.perSide ? ' on' : ''}`} aria-pressed={v.perSide} title="Each side (unilateral)" onClick={() => onChange({ ...v, perSide: !v.perSide })}>
          per side
        </button>
      ) : (
        v.perSide && <span className="dim">/side</span>
      )}
    </>
  )
}
