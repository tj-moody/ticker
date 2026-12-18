import { useNavigate } from 'react-router'
import type { LogSummary, SetValues } from '../api'
import { toDisplay, type Unit } from '../units'
import { fmtDuration } from './RestTimer'

export const shortDate = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

/** A planned exercise's sets in a few characters: "3 × 8 reps", "3 × 20 s /side", "8, 6, 4 reps". */
export function planSummary(sets: SetValues[], dist: Unit) {
  if (!sets.length) return ''
  const one = (s: SetValues) =>
    [s.reps != null && String(s.reps), s.distanceM != null && `${toDisplay(s.distanceM, dist)} ${dist.label}`, s.durationSec != null && `${s.durationSec} s`]
      .filter(Boolean)
      .join(' × ')
  const parts = sets.map(one)
  const repsOnly = sets.every((s) => s.reps != null && s.distanceM == null && s.durationSec == null)
  const body = parts.every((p) => p === parts[0]) ? `${sets.length} × ${parts[0]}` : parts.join(', ')
  return body + (repsOnly ? ' reps' : '') + (sets.every((s) => s.perSide) ? ' /side' : '')
}

/** Logs as tappable rows: status, workout, progress, duration. */
export function LogList({ rows, showDate = true, empty }: { rows: LogSummary[]; showDate?: boolean; empty?: string }) {
  const navigate = useNavigate()
  if (!rows.length) return empty ? <p className="dim small-text" style={{ margin: 0 }}>{empty}</p> : null
  return (
    <div className="list">
      {rows.map((w) => {
        const done = w.finishedAt != null
        const mins =
          done && w.startedAt ? fmtDuration((new Date(w.finishedAt!).getTime() - new Date(w.startedAt).getTime()) / 1000) : null
        return (
          <button key={w.id} className="list-row" onClick={() => navigate(`/logs/${w.id}`)}>
            <span className={`status-dot${done ? ' done' : ''}`} aria-label={done ? 'Finished' : 'In progress'}>
              {done ? '✓' : ''}
            </span>
            <span className="list-main">
              <span className="list-title">{w.workoutName ?? 'Freestyle'}</span>
              <span className="dim small-text">
                {[
                  showDate && shortDate(w.date),
                  w.setsTotal ? `${w.setsDone}/${w.setsTotal} sets` : 'no sets',
                  w.exerciseCount ? `${w.exerciseCount} exercise${w.exerciseCount === 1 ? '' : 's'}` : null,
                  mins,
                  !done && 'in progress',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            <span className="dim" aria-hidden>→</span>
          </button>
        )
      })}
    </div>
  )
}
