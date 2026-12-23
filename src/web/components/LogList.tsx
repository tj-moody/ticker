import { useState, type CSSProperties } from 'react'
import { useNavigate } from 'react-router'
import type { LogSummary, SetValues } from '../api'
import { toDisplay, type Unit } from '../units'
import { ActivitySheet } from './ActivitySheet'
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

/** Logs as tappable rows. The candle fills with how much of the workout got done. */
export function LogList({ rows, showDate = true, empty }: { rows: LogSummary[]; showDate?: boolean; empty?: string }) {
  const navigate = useNavigate()
  const [editing, setEditing] = useState<LogSummary | null>(null)
  if (!rows.length) return empty ? <p className="dim" style={{ margin: 0 }}>{empty}</p> : null
  return (
    <div className="list">
      {rows.map((w) => {
        const sec = w.finishedAt && w.startedAt ? (new Date(w.finishedAt).getTime() - new Date(w.startedAt).getTime()) / 1000 : null
        const sub = [showDate && shortDate(w.date), !w.finishedAt && 'in progress'].filter(Boolean).join(', ')
        if (w.name)
          return (
            <button key={w.id} className="list-row" onClick={() => setEditing(w)}>
              <span className="activity-mark" aria-hidden />
              <span className="list-main">
                <span className="list-title">{w.name}</span>
                {showDate && <span className="dim small-text">{shortDate(w.date)}</span>}
                {w.notes && <span className="dim small-text clamp">{w.notes}</span>}
              </span>
            </button>
          )
        return (
          <button key={w.id} className="list-row" onClick={() => navigate(`/logs/${w.id}`)}>
            <span className="fill-candle" style={{ '--f': w.setsTotal ? w.setsDone / w.setsTotal : 0 } as CSSProperties} aria-hidden />
            <span className="list-main">
              <span className="list-title">{w.workoutName ?? 'Freestyle'}</span>
              {sub && <span className="dim small-text">{sub}</span>}
            </span>
            <span className="list-figures">
              <span>{w.setsTotal ? `${w.setsDone} of ${w.setsTotal} sets` : 'No sets'}</span>
              {/* longer than this, it was left open: the time means nothing */}
              {sec != null && sec < 6 * 3600 && <span className="dim small-text">{fmtDuration(sec)}</span>}
            </span>
          </button>
        )
      })}
      {editing && <ActivitySheet activity={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
