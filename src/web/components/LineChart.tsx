import { useEffect, useRef, useState } from 'react'

export interface Series {
  key: string
  label: string
  color: string // CSS color, e.g. var(--series-1)
  points: { date: string; value: number; detail?: string }[]
}

const DAY = 86_400_000
const t = (d: string) => Date.parse(`${d}T00:00:00Z`)

function niceTicks(min: number, max: number, count = 5) {
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1
    min -= pad
    max += pad
  }
  const raw = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10))
  return ticks
}

function dateTicks(min: number, max: number, width: number) {
  const span = max - min
  const maxTicks = Math.max(2, Math.floor(width / 80))
  const out: number[] = []
  if (span <= 0) return [min]
  if (span <= 120 * DAY) {
    // weekly-ish ticks
    const step = Math.ceil(span / DAY / maxTicks) * DAY
    for (let v = min; v <= max; v += step) out.push(v)
  } else {
    // month starts
    const d = new Date(min)
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() + 1)
    const months: number[] = []
    while (d.getTime() <= max) {
      months.push(d.getTime())
      d.setUTCMonth(d.getUTCMonth() + 1)
    }
    const every = Math.ceil(months.length / maxTicks)
    months.forEach((m, i) => i % every === 0 && out.push(m))
  }
  return out
}

const fmtDate = (ms: number, withYear = false) =>
  new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: withYear ? 'numeric' : undefined, timeZone: 'UTC' })

/**
 * Single-axis line chart with crosshair + tooltip. All series share one y
 * scale (caller is responsible for making units comparable).
 */
export function LineChart({
  series,
  formatValue,
  directLabels,
  height = 300,
}: {
  series: Series[]
  formatValue: (v: number) => string
  directLabels: boolean
  height?: number
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  const [hoverX, setHoverX] = useState<number | null>(null)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const all = series.flatMap((s) => s.points)
  const xs = all.map((p) => t(p.date))
  const ys = all.map((p) => p.value)
  const xMin = Math.min(...xs)
  const xMax = Math.max(...xs)
  const yTicks = niceTicks(Math.min(...ys), Math.max(...ys))
  const yMin = yTicks[0]
  const yMax = yTicks.at(-1)!

  const labelRoom = directLabels ? Math.min(120, width * 0.28) : 12
  const m = { top: 12, right: labelRoom, bottom: 26, left: 44 }
  const iw = width - m.left - m.right
  const ih = height - m.top - m.bottom
  const sx = (ms: number) => m.left + (xMax === xMin ? iw / 2 : ((ms - xMin) / (xMax - xMin)) * iw)
  const sy = (v: number) => m.top + ih - ((v - yMin) / (yMax - yMin || 1)) * ih

  // distinct session dates, for snapping the crosshair
  const dates = [...new Set(all.map((p) => p.date))].sort()
  const hoverDate =
    hoverX == null
      ? null
      : dates.reduce((best, d) => (Math.abs(sx(t(d)) - hoverX) < Math.abs(sx(t(best)) - hoverX) ? d : best), dates[0])
  const hovered = hoverDate
    ? series.flatMap((s) => {
        const p = s.points.find((q) => q.date === hoverDate)
        return p ? [{ s, p }] : []
      })
    : []

  // end labels, nudged apart vertically so they don't overlap
  const ends = directLabels
    ? series
        .filter((s) => s.points.length)
        .map((s) => {
          const last = s.points.at(-1)!
          return { s, y: sy(last.value), x: sx(t(last.date)) }
        })
        .sort((a, b) => a.y - b.y)
    : []
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14

  const onMove = (clientX: number) => {
    const r = wrap.current?.getBoundingClientRect()
    if (r) setHoverX(clientX - r.left)
  }

  const multiYear = new Date(xMin).getUTCFullYear() !== new Date(xMax).getUTCFullYear()

  return (
    <div ref={wrap} className="chart" style={{ position: 'relative' }}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={`Line chart of ${series.map((s) => s.label).join(', ')}`}
        onMouseMove={(e) => onMove(e.clientX)}
        onMouseLeave={() => setHoverX(null)}
        onTouchStart={(e) => onMove(e.touches[0].clientX)}
        onTouchMove={(e) => onMove(e.touches[0].clientX)}
        style={{ display: 'block', touchAction: 'pan-y' }}
      >
        {/* grid + y axis */}
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={m.left} x2={m.left + iw} y1={sy(v)} y2={sy(v)} className="chart-grid" />
            <text x={m.left - 6} y={sy(v)} dy="0.32em" textAnchor="end" className="chart-tick">
              {formatValue(v)}
            </text>
          </g>
        ))}
        <line x1={m.left} x2={m.left + iw} y1={m.top + ih} y2={m.top + ih} className="chart-axis" />
        {dateTicks(xMin, xMax, iw).map((ms) => (
          <text key={ms} x={sx(ms)} y={height - 8} textAnchor="middle" className="chart-tick">
            {fmtDate(ms, multiYear && new Date(ms).getUTCMonth() === 0)}
          </text>
        ))}

        {/* crosshair */}
        {hoverDate && <line x1={sx(t(hoverDate))} x2={sx(t(hoverDate))} y1={m.top} y2={m.top + ih} className="chart-crosshair" />}

        {/* series */}
        {series.map((s) => (
          <g key={s.key}>
            <polyline
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={s.points.map((p) => `${sx(t(p.date))},${sy(p.value)}`).join(' ')}
            />
            {s.points.map((p) => {
              const on = p.date === hoverDate
              return (
                <circle
                  key={p.date}
                  cx={sx(t(p.date))}
                  cy={sy(p.value)}
                  r={on ? 5 : s.points.length > 40 ? 0 : 3}
                  fill={s.color}
                  stroke="var(--bg)"
                  strokeWidth={2}
                />
              )
            })}
          </g>
        ))}

        {/* direct labels at line ends (text ink, colored tick carries identity) */}
        {ends.map(({ s, x, y }) => (
          <g key={s.key}>
            <line x1={x + 6} x2={x + 14} y1={y} y2={y} stroke={s.color} strokeWidth={2} strokeLinecap="round" />
            <text x={x + 18} y={y} dy="0.32em" className="chart-label">
              {s.label.length > 16 ? `${s.label.slice(0, 15)}…` : s.label}
            </text>
          </g>
        ))}
      </svg>

      {hoverDate && hovered.length > 0 && (
        <div
          className="chart-tooltip"
          style={{
            left: Math.min(Math.max(sx(t(hoverDate)) + 12, 0), width - 200),
            top: m.top,
          }}
        >
          <div className="chart-tooltip-date">{fmtDate(t(hoverDate), true)}</div>
          {hovered.map(({ s, p }) => (
            <div key={s.key} className="chart-tooltip-row">
              <span className="swatch" style={{ background: s.color }} />
              <span className="chart-tooltip-name">{s.label}</span>
              <span className="chart-tooltip-value">{formatValue(p.value)}</span>
              {p.detail && <span className="dim chart-tooltip-detail">{p.detail}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
