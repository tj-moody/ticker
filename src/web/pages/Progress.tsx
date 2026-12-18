import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api, type Exercise, type HistoryRow } from '../api'
import { ExercisePicker } from '../components/ExercisePicker'

// Epley estimated 1RM
const e1rm = (w: number, r: number) => (r === 1 ? w : w * (1 + r / 30))

interface Session {
  date: string
  sets: HistoryRow[]
}

function summarize(e: Exercise, s: Session) {
  const out: Record<string, string> = {}
  if (e.tracksWeight && e.tracksReps) {
    const top = s.sets.reduce((a, b) => ((b.weight ?? 0) > (a.weight ?? 0) ? b : a))
    out['Top set'] = `${top.weight ?? 0}kg × ${top.reps ?? 0}`
    out['e1RM'] = Math.max(...s.sets.map((x) => e1rm(x.weight ?? 0, x.reps ?? 0))).toFixed(1)
    out['Volume'] = String(s.sets.reduce((a, x) => a + (x.weight ?? 0) * (x.reps ?? 0), 0))
  } else if (e.tracksReps) {
    out['Best'] = `${Math.max(...s.sets.map((x) => x.reps ?? 0))} reps`
    out['Total'] = String(s.sets.reduce((a, x) => a + (x.reps ?? 0), 0))
  }
  if (e.tracksTime) out['Best time'] = `${Math.max(...s.sets.map((x) => x.durationSec ?? 0))}s`
  if (e.tracksDistance) out['Distance'] = `${s.sets.reduce((a, x) => a + (x.distanceM ?? 0) * (x.reps ?? 1), 0)}m`
  out['Sets'] = String(s.sets.length)
  return out
}

export default function Progress() {
  const [ex, setEx] = useState<Exercise | null>(null)
  const { data = [] } = useQuery({
    queryKey: ['history', ex?.id],
    queryFn: () => api.get<HistoryRow[]>(`/exercises/${ex!.id}/history`),
    enabled: ex != null,
  })

  const sessions: Session[] = []
  for (const r of data) {
    const last = sessions.at(-1)
    if (last?.date === r.date) last.sets.push(r)
    else sessions.push({ date: r.date, sets: [r] })
  }
  const rows = ex ? sessions.map((s) => ({ date: s.date, ...summarize(ex, s) })) : []
  const cols = rows[0] ? Object.keys(rows[0]).filter((k) => k !== 'date') : []

  return (
    <section className="stack">
      <div className="row">
        <ExercisePicker onPick={setEx} />
        {ex && <strong>{ex.name}</strong>}
      </div>
      {ex && rows.length === 0 && <p className="dim">No completed sets logged yet.</p>}
      {rows.length > 0 && (
        <table>
          <thead>
            <tr><th>Date</th>{cols.map((c) => <th key={c}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.date}>
                <td>{r.date}</td>
                {cols.map((c) => <td key={c}>{(r as Record<string, string>)[c]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
