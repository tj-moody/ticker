import { useQueries, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { api, type Exercise, type HistoryRow } from '../api'
import { LineChart, type Series } from '../components/LineChart'
import { useExercises } from './Exercises'
import { useUnits, type Units } from '../units'

// ── metrics ─────────────────────────────────────────────────────────────

type LiftMetric = 'e1rm' | 'top' | 'volume'
type Kind = 'weighted' | 'reps' | 'time' | 'distance'

const kindOf = (e: Exercise): Kind =>
  e.tracksWeight && e.tracksReps ? 'weighted' : e.tracksDistance ? 'distance' : e.tracksTime ? 'time' : 'reps'

const LIFT_LABEL: Record<LiftMetric, string> = { e1rm: 'Est. 1RM', top: 'Top weight', volume: 'Volume' }

function metricFor(kind: Kind, lift: LiftMetric, units: Units, e: Exercise): { label: string; unit: string } {
  if (kind === 'weighted') return { label: LIFT_LABEL[lift], unit: lift === 'volume' ? `${units.weight.label}·reps` : units.weight.label }
  if (kind === 'time') return { label: 'Longest set', unit: 's' }
  if (kind === 'distance') return { label: 'Total distance', unit: units.distance(e).label }
  return { label: 'Best set', unit: 'reps' }
}

const fmtNum = (n: number) => String(+n.toFixed(1))

/** One value per session date, plus a short description of the deciding set. */
function sessionValues(rows: HistoryRow[], kind: Kind, lift: LiftMetric, units: Units, e: Exercise) {
  const wf = units.weight.factor
  const df = units.distance(e).factor
  const byDate = new Map<string, HistoryRow[]>()
  for (const r of rows) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r])
  const out: { date: string; value: number; detail?: string }[] = []
  for (const [date, sets] of byDate) {
    let value = 0
    let detail: string | undefined
    if (kind === 'weighted') {
      if (lift === 'volume') {
        value = sets.reduce((a, s) => a + ((s.weight ?? 0) / wf) * (s.reps ?? 0), 0)
        detail = `${sets.length} sets`
      } else {
        for (const s of sets) {
          const w = (s.weight ?? 0) / wf
          const r = s.reps ?? 0
          if (w <= 0 || r <= 0) continue
          const v = lift === 'top' ? w : r === 1 ? w : w * (1 + r / 30) // Epley
          if (v > value) {
            value = v
            detail = `${fmtNum(w)} ${units.weight.label} × ${r}`
          }
        }
      }
    } else if (kind === 'reps') {
      value = Math.max(...sets.map((s) => s.reps ?? 0))
    } else if (kind === 'time') {
      value = Math.max(...sets.map((s) => s.durationSec ?? 0))
    } else {
      value = sets.reduce((a, s) => a + ((s.distanceM ?? 0) / df) * (s.reps ?? 1), 0)
    }
    if (value > 0) out.push({ date, value, detail })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

// ── selection (in the URL, so views can be bookmarked) ──────────────────
// ?ex=65.0,120.1  ->  exercise 65 in color slot 0, exercise 120 in slot 1.
// Slots stick to the exercise: removing one never repaints the others.

const MAX_SERIES = 8
const parseSel = (v: string | null) =>
  (v ?? '')
    .split(',')
    .filter(Boolean)
    .map((p) => p.split('.').map(Number))
    .filter(([id, slot]) => Number.isInteger(id) && slot >= 0 && slot < MAX_SERIES)
    .map(([id, slot]) => ({ id, slot }))

const RANGES = [
  ['3M', 90],
  ['6M', 182],
  ['1Y', 365],
  ['All', 0],
] as const

export default function Progress() {
  const [params, setParams] = useSearchParams()
  const sel = parseSel(params.get('ex'))
  const lift = (params.get('lift') as LiftMetric) || 'e1rm'
  const range = params.get('range') || 'All'
  const wantPct = params.get('mode') === 'pct'
  const [showTable, setShowTable] = useState(false)

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) v == null ? next.delete(k) : next.set(k, v)
    setParams(next, { replace: true })
  }
  const setSel = (s: { id: number; slot: number }[]) => set({ ex: s.map((x) => `${x.id}.${x.slot}`).join(',') || null })

  const add = (e: Exercise) => {
    if (sel.some((s) => s.id === e.id) || sel.length >= MAX_SERIES) return
    const used = new Set(sel.map((s) => s.slot))
    const slot = [...Array(MAX_SERIES).keys()].find((i) => !used.has(i))!
    setSel([...sel, { id: e.id, slot }])
  }

  const { data: exercises = [] } = useExercises()
  const du = useUnits()
  const byId = new Map(exercises.map((e) => [e.id, e]))
  const histories = useQueries({
    queries: sel.map((s) => ({
      queryKey: ['history', s.id],
      queryFn: () => api.get<HistoryRow[]>(`/exercises/${s.id}/history`),
    })),
  })

  const days = RANGES.find(([r]) => r === range)?.[1] ?? 0
  const since = days ? new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10) : ''

  const built = sel.flatMap((s, i) => {
    const ex = byId.get(s.id)
    const rows = histories[i]?.data
    if (!ex || !rows) return []
    const kind = kindOf(ex)
    const metric = metricFor(kind, lift, du, ex)
    const points = sessionValues(rows, kind, lift, du, ex).filter((p) => p.date >= since)
    return [{ sel: s, ex, kind, metric, points }]
  })

  const units = new Set(built.map((b) => b.metric.unit))
  const mixedUnits = units.size > 1
  const pct = wantPct || mixedUnits // one axis: different units must be indexed
  const loading = histories.some((h) => h.isLoading)

  const series: Series[] = built
    .filter((b) => b.points.length)
    .map((b) => {
      const base = b.points[0].value
      return {
        key: String(b.ex.id),
        label: b.ex.name,
        color: `var(--series-${b.sel.slot + 1})`,
        points: b.points.map((p) => ({
          date: p.date,
          value: pct ? (p.value / base - 1) * 100 : p.value,
          detail: pct ? `${fmtNum(p.value)} ${b.metric.unit}${p.detail ? ` · ${p.detail}` : ''}` : p.detail,
        })),
      }
    })
  const empty = built.filter((b) => !b.points.length)
  const unit = [...units][0] ?? ''
  const formatValue = pct ? (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)}%` : (v: number) => `${fmtNum(v)} ${unit}`

  const hasLifts = built.some((b) => b.kind === 'weighted')

  return (
    <section className="stack">
      <h1>Progress</h1>
      {/* selection doubles as the legend */}
      <div className="row">
        {sel.map((s) => {
          const ex = byId.get(s.id)
          const b = built.find((x) => x.sel.id === s.id)
          return (
            <span key={s.id} className="chip legend-chip">
              <span className="swatch" style={{ background: `var(--series-${s.slot + 1})` }} />
              {ex?.name ?? '…'}
              {b && <span className="dim"> · {b.metric.label}</span>}
              <button className="linklike" aria-label={`Remove ${ex?.name}`} onClick={() => setSel(sel.filter((x) => x.id !== s.id))}>
                ×
              </button>
            </span>
          )
        })}
        {sel.length < MAX_SERIES ? (
          <LoggedPicker exclude={new Set(sel.map((s) => s.id))} onPick={add} />
        ) : (
          <span className="dim small-text">Up to {MAX_SERIES} exercises</span>
        )}
      </div>

      {sel.length > 0 && (
        <div className="row">
          {RANGES.map(([r]) => (
            <button key={r} className={`chip small${range === r ? ' selected' : ''}`} onClick={() => set({ range: r === 'All' ? null : r })}>
              {r}
            </button>
          ))}
          <span style={{ width: 12 }} />
          <button className={`chip small${!pct ? ' selected' : ''}`} disabled={mixedUnits} onClick={() => set({ mode: null })} title={mixedUnits ? 'Selected exercises use different units' : undefined}>
            Absolute
          </button>
          <button className={`chip small${pct ? ' selected' : ''}`} onClick={() => set({ mode: 'pct' })}>
            % change
          </button>
          {hasLifts && (
            <>
              <span style={{ width: 12 }} />
              <select value={lift} onChange={(e) => set({ lift: e.target.value === 'e1rm' ? null : e.target.value })} aria-label="Metric for weighted exercises">
                {(Object.keys(LIFT_LABEL) as LiftMetric[]).map((k) => (
                  <option key={k} value={k}>{LIFT_LABEL[k]}</option>
                ))}
              </select>
            </>
          )}
        </div>
      )}

      {mixedUnits && <p className="dim small-text" style={{ margin: 0 }}>Units differ ({[...units].join(', ')}), so each line shows % change from its first session in range.</p>}

      {sel.length === 0 ? (
        <p className="dim">Pick exercises to chart. Add several to compare.</p>
      ) : loading ? (
        <p className="dim">Loading…</p>
      ) : series.length === 0 ? (
        <p className="dim">No completed sets in this range.</p>
      ) : (
        <>
          <LineChart series={series} formatValue={formatValue} directLabels={series.length <= 4} />
          {empty.length > 0 && <p className="dim small-text" style={{ margin: 0 }}>No data in range: {empty.map((b) => b.ex.name).join(', ')}</p>}
          <div>
            <button className="linklike" onClick={() => setShowTable(!showTable)}>{showTable ? 'Hide table' : 'Show table'}</button>
          </div>
          {showTable && <DataTable series={series} formatValue={formatValue} />}
        </>
      )}
    </section>
  )
}

function DataTable({ series, formatValue }: { series: Series[]; formatValue: (v: number) => string }) {
  const dates = [...new Set(series.flatMap((s) => s.points.map((p) => p.date)))].sort().reverse()
  return (
    <table>
      <thead>
        <tr>
          <th>Date</th>
          {series.map((s) => (
            <th key={s.key}>
              <span className="swatch" style={{ background: s.color }} /> {s.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {dates.map((d) => (
          <tr key={d}>
            <td>{d}</td>
            {series.map((s) => {
              const p = s.points.find((x) => x.date === d)
              return (
                <td key={s.key} className="num-cell">
                  {p ? formatValue(p.value) : ''}
                  {p?.detail && <span className="dim"> · {p.detail}</span>}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

interface LoggedExercise {
  id: number
  lastDate: string
  sessions: number
}

/**
 * Picker limited to exercises with logged data: recent ones as one-tap
 * suggestions, search over the rest.
 */
function LoggedPicker({ exclude, onPick }: { exclude: Set<number>; onPick: (e: Exercise) => void }) {
  const { data: logged = [], isLoading } = useQuery({
    queryKey: ['exercises', 'logged'],
    queryFn: () => api.get<LoggedExercise[]>('/exercises/logged'),
  })
  const { data: exercises = [] } = useExercises()
  const byId = new Map(exercises.map((e) => [e.id, e]))
  const [q, setQ] = useState('')

  const available = logged.filter((l) => !exclude.has(l.id) && byId.has(l.id)).map((l) => ({ ...l, ex: byId.get(l.id)! }))
  if (isLoading) return null
  if (!logged.length) return <span className="dim small-text">Log some workouts to see progress here.</span>
  if (!available.length) return null

  const s = q.trim().toLowerCase()
  const matches = s ? available.filter((a) => a.ex.name.toLowerCase().includes(s)) : available.slice(0, 6)

  return (
    <div className="stack" style={{ gap: 6, flexBasis: '100%' }}>
      {available.length > 6 && (
        <input placeholder="Search logged exercises…" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} />
      )}
      <div className="row">
        {!s && <span className="dim small-text">Recent:</span>}
        {matches.map((a) => (
          <button
            key={a.id}
            className="chip small"
            title={`${a.sessions} session${a.sessions === 1 ? '' : 's'}, last ${a.lastDate}`}
            onClick={() => {
              onPick(a.ex)
              setQ('')
            }}
          >
            + {a.ex.name}
          </button>
        ))}
        {s && !matches.length && <span className="dim small-text">No logged exercise matches.</span>}
      </div>
    </div>
  )
}
