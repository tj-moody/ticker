import type { CSSProperties } from 'react'
import type { LoggedSet } from '../api'
import { amount, changes, setText, trendOf, type LogEntry } from '../session'
import { fromDisplay, toDisplay, useUnits, type Unit } from '../units'
import { useHold } from './useHold'
import { extendRest, fmtDuration, stopRest, useRest } from './RestTimer'

/**
 * The set you're on, sized to read from the bench. Green: lift. Amber: rest,
 * draining away to show the green underneath as time runs out.
 * A set that's already done opens here too, in a quiet panel, to correct it.
 */
export function Stage({
  entry,
  set,
  onChange,
  onDone,
  onUndo,
  onRemove,
  onDetails,
  onClose,
  showWeaker,
}: {
  entry: LogEntry
  set: LoggedSet
  onChange: (patch: Partial<LoggedSet>) => void
  onDone: () => void
  onUndo: () => void
  onRemove: () => void
  onDetails: () => void
  /** leave a set you opened from the list */
  onClose?: () => void
  /** also point out when a set is below last time */
  showWeaker: boolean
}) {
  const units = useUnits()
  const rest = useRest()
  const ex = entry.exercise
  const dist = units.distance(ex)
  const index = entry.sets.findIndex((s) => s.id === set.id)
  const prev = entry.previous?.sets[index]
  const review = set.completed
  const resting = rest.resting && !review
  const justStarted = resting && rest.elapsed < 0.6 // the amber bursts out of the Done button
  // sprints and carries: the time is the result, so count up. Holds count down.
  const holdFor = ex.tracksDistance ? null : set.durationSec || null
  const hold = useHold({
    target: holdFor,
    sides: set.perSide && holdFor ? 2 : 1,
    onTime: (durationSec) => onChange({ durationSec }),
    onComplete: onDone,
  })
  const timing = hold.run
  const place = `Set ${index + 1} of ${entry.sets.length}`

  return (
    <div className={`stage${review ? ' review' : ''}${resting ? ' resting' : ''}${timing ? ' timing' : ''}`}>
      {resting && <div className={`stage-rest${justStarted ? ' burst' : ''}`} style={{ '--left': rest.remaining / rest.target } as CSSProperties} aria-hidden />}
      {timing && <div className="stage-hold" style={{ '--done': hold.progress } as CSSProperties} aria-hidden />}
      <span className="sr-only" role="status">{rest.over && !review ? 'Rest over' : ''}</span>

      <div className="stage-head">
        <div>
          <h2>{ex.name}</h2>
          <p>
            {resting ? `Next: set ${index + 1} of ${entry.sets.length}` : place}
            {set.perSide && (timing && holdFor ? `, side ${timing.side} of 2` : ', each side')}
          </p>
        </div>
        {(ex.images.length > 0 || ex.instructions.length > 0) && !timing && (
          <button className="stage-how" onClick={onDetails}>How to</button>
        )}
      </div>

      {resting ? (
        <div className="stage-count">
          <span className="stage-clock" role="timer" aria-label="Rest left">{fmtDuration(Math.ceil(rest.remaining))}</span>
          <span className="stage-next">{setText(set, units.weight, dist)}</span>
        </div>
      ) : timing ? (
        <div className="stage-count">
          <span key={`${timing.phase}${timing.side}`} className="stage-clock" role="timer" aria-label={timing.phase === 'ready' ? 'Starting in' : 'Time'}>
            {timing.phase === 'ready' ? hold.seconds : fmtDuration(hold.seconds)}
          </span>
          <span className="stage-next">{timing.phase === 'going' ? (holdFor ? 'Hold' : 'Go') : timing.side > 1 ? 'Switch sides' : 'Get ready'}</span>
        </div>
      ) : (
        <>
          <div className="stage-fields">
            {ex.tracksReps && <Dial label="reps" value={set.reps} step={1} onChange={(reps) => onChange({ reps })} />}
            {ex.tracksDistance && (
              <Dial label={dist.label} unit={dist} value={set.distanceM} step={ex.longDistance ? 0.5 : 5} onChange={(distanceM) => onChange({ distanceM })} />
            )}
            {ex.tracksTime && <Dial label="seconds" value={set.durationSec} step={5} onChange={(durationSec) => onChange({ durationSec })} />}
            {ex.tracksWeight && (
              <Dial
                label={units.weight.label}
                unit={units.weight}
                value={set.weight}
                step={units.weight.label === 'lb' ? 5 : 2.5}
                onChange={(weight) => onChange({ weight })}
              />
            )}
          </div>
          {entry.progress && <Versus set={set} prev={prev} entry={entry} wu={units.weight} dist={dist} showWeaker={showWeaker} />}
          {entry.notes && !review && <p className="stage-note">{entry.notes}</p>}
        </>
      )}

      <div className="stage-actions">
        {resting ? (
          <>
            <button className="stage-side" onClick={() => extendRest(30)}>+30 s</button>
            {/* the button you just tapped was here: a double tap mustn't skip the rest */}
            <button className="stage-main" onClick={() => rest.elapsed > 0.7 && stopRest()}>Skip rest</button>
          </>
        ) : timing ? (
          <button className="stage-main" onClick={hold.stop}>{timing.phase === 'ready' ? 'Cancel' : 'Stop'}</button>
        ) : review ? (
          <>
            <button className="stage-side" onClick={onUndo}>Mark not done</button>
            <button className="stage-main" onClick={onClose}>Close</button>
          </>
        ) : ex.tracksTime ? (
          <>
            <button className="stage-side" onClick={hold.start}>Start timer</button>
            <button className="stage-main" onClick={onDone}>Done</button>
          </>
        ) : (
          <button className="stage-main" onClick={onDone}>Done</button>
        )}
      </div>

      {/* stays, empty, while resting: keeps Skip rest exactly where Done was */}
      <div className="stage-foot">
        <span>{rest.over && !review ? `Rested ${fmtDuration(rest.elapsed)}` : ''}</span>
        {!resting && !timing && <button onClick={onRemove}>Remove set</button>}
      </div>
    </div>
  )
}

/** Last time's numbers for this set, and what's better today as you change them. */
function Versus({ set, prev, entry, wu, dist, showWeaker }: { showWeaker: boolean; set: LoggedSet; prev?: LogEntry['sets'][number] | NonNullable<LogEntry['previous']>['sets'][number]; entry: LogEntry; wu: Unit; dist: Unit }) {
  if (!prev || !(amount(prev, dist) || prev.weight)) return null
  const trend = trendOf(set, prev)
  const all = changes(set, prev, entry.exercise, wu, dist)
  const diff = showWeaker ? all : trend === 'up' ? all.filter((c) => c.startsWith('+')) : []
  return (
    <p className="versus">
      <span>Last time {setText(prev, wu, dist)}</span>
      {diff.length > 0 && <strong className={trend}>{diff.join(', ')}</strong>}
    </p>
  )
}

/** A number big enough to read lying down: nudge it with − and +, or tap it to type. */
function Dial({ label, value, step, unit, onChange }: { label: string; value: number | null; step: number; unit?: Unit; onChange: (v: number | null) => void }) {
  const shown = value == null ? null : unit ? toDisplay(value, unit) : value
  const store = (n: number | null) => onChange(n != null && unit ? fromDisplay(n, unit) : n)
  // land on round numbers: 11.02 goes up to 15, not 16.02
  const nudge = (dir: 1 | -1) => {
    const n = (shown ?? 0) / step
    store(Math.max(0, +((dir > 0 ? Math.floor(n + 1e-6) + 1 : Math.ceil(n - 1e-6) - 1) * step).toFixed(2)))
  }
  const text = shown == null ? '' : String(shown)
  return (
    <div className="dial">
      <label>
        <input
          type="number"
          inputMode="decimal"
          step="any"
          min="0"
          placeholder="0"
          value={text}
          style={{ '--chars': Math.max(2, text.length) } as CSSProperties}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          onChange={(e) => store(e.target.value === '' ? null : Math.max(0, Number(e.target.value)))}
        />
        <span>{label}</span>
      </label>
      <div className="dial-steps">
        <button onClick={() => nudge(-1)} disabled={!shown} aria-label={`Less, ${label}`}>−</button>
        <button onClick={() => nudge(1)} aria-label={`More, ${label}`}>+</button>
      </div>
    </div>
  )
}
