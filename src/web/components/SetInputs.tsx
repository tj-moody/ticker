import type { Exercise, SetValues } from '../api'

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
  const field = (k: 'reps' | 'weight' | 'durationSec' | 'distanceM', unit: string, step = '1') => (
    <label className="row" style={{ gap: 4 }}>
      <input className="num" type="number" inputMode="decimal" step={step} min="0" value={v[k] ?? ''} onChange={(ev) => onChange({ ...v, [k]: num(ev.target.value) })} />
      <span className="dim">{unit}</span>
    </label>
  )
  return (
    <>
      {e.tracksReps && field('reps', 'reps')}
      {e.tracksDistance && field('distanceM', 'm', 'any')}
      {e.tracksTime && field('durationSec', 's')}
      {mode === 'log' && e.tracksWeight && field('weight', 'kg', 'any')}
      {mode === 'plan' ? (
        <button className={`chip${v.perSide ? ' selected' : ''}`} style={{ padding: '1px 8px' }} onClick={() => onChange({ ...v, perSide: !v.perSide })}>
          /side
        </button>
      ) : (
        v.perSide && <span className="dim">/side</span>
      )}
    </>
  )
}
