import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { QuoteSet } from '../session'
import { toDisplay, useUnits } from '../units'
import { useNow } from './RestTimer'

const MIN = 60_000
const WORK = 40_000 // roughly how long a set takes, until there's a real pace to go by
const LONGEST_GAP = 45 * MIN // past this the workout was put down, and clock time says nothing

/** Up to about four round times (ms) along the bottom. */
function timeTicks(length: number) {
  const step = 1000 * ([5, 10, 15, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600].find((s) => length / (s * 1000) <= 4.5) ?? 7200)
  return Array.from({ length: Math.floor(length / step) + 1 }, (_, i) => i * step)
}
const tickText = (ms: number) => (!ms ? 'Start' : ms % MIN === 0 ? `${ms / MIN} min` : ms < MIN ? `${ms / 1000} s` : `${Math.floor(ms / MIN)}:${String((ms % MIN) / 1000).padStart(2, '0')}`)

type Spot = { x: number; y: number }

/** Glide every spot to where it now belongs. New ones grow out of `head`'s old place. */
function useGlide(target: Record<string, Spot>) {
  const [shown, setShown] = useState(target)
  const latest = useRef(target)
  const key = JSON.stringify(target)
  useEffect(() => {
    const to = JSON.parse(key) as Record<string, Spot>
    const from = latest.current
    const began = performance.now()
    const ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450
    let frame = 0
    const step = () => {
      const t = ms ? Math.min(1, (performance.now() - began) / ms) : 1
      const k = 1 - (1 - t) ** 3
      latest.current = Object.fromEntries(
        Object.entries(to).map(([id, b]) => {
          const a = from[id] ?? from.head
          return [id, { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }]
        }),
      )
      setShown(latest.current)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [key])
  return (id: string) => shown[id] ?? shown.head
}

/**
 * The workout as an intraday stock chart of the sets done. Every dot is a set
 * and lifts the line: more if it beat last time (a ring), a little less if it
 * was weaker, but never down. The bottom is clock time, so rests are flat and
 * the line keeps moving right while you take one. Under it is a segment per
 * set, ending at its dot, then a block per exercise, numbered as in the list.
 * Drag along it to read a set.
 *
 * The width follows your own pace, so what's done always fills its share, and
 * sets finished in a burst are spread out enough to tell apart.
 */
export function Quote({ sets, currentId, startedAt, restSec, finished = false }: {
  sets: QuoteSet[]
  currentId?: number | null
  startedAt: number | null
  restSec: number
  finished?: boolean
}) {
  const [picked, setPicked] = useState<number | null>(null)
  const now = useNow(finished ? 60_000 : 2000)
  const units = useUnits()

  const n = sets.length
  const done = sets.filter((s) => s.done)
  const todo = sets.filter((s) => !s.done)
  const byTime = done.every((s) => s.at != null) ? [...done].sort((a, b) => a.at! - b.at!) : done
  const times = byTime.map((s) => s.at ?? 0)
  const last = times.at(-1) ?? startedAt ?? 0
  // clock time only when every set has one and nothing took a break; otherwise even spacing
  const clock =
    startedAt != null &&
    (done.length > 0 || !finished) &&
    done.every((s) => s.at != null) &&
    [...times, ...(finished || !todo.length ? [] : [now])].every((t, i, all) => t - (i ? all[i - 1] : startedAt) < LONGEST_GAP)

  // each finished set's share of the width: its real time, but at least half the average
  const gaps = times.map((t, i) => Math.max(0, t - (i ? times[i - 1] : (startedAt ?? 0))))
  const least = Math.max(1, gaps.reduce((a, g) => a + g, 0) / (2 * Math.max(1, gaps.length)))
  const ends: number[] = []
  for (const g of gaps) ends.push((ends.at(-1) ?? 0) + Math.max(g, least))
  const worked = ends.at(-1) ?? 0
  const pace = done.length ? worked / done.length : WORK + restSec * 1000
  // time stops with the last set, so waiting to tap Finish doesn't squash the line
  const resting = clock && !finished && todo.length ? Math.max(0, now - last) : 0
  // skipped sets have no place on a finished clock
  const ahead = clock && finished ? [] : todo
  const length = worked + resting + ahead.length * pace
  const headX = clock ? (worked + resting) / length : done.length / Math.max(1, n)
  const spots = [
    ...byTime.map((set, i) => ({ set, x: clock ? ends[i] / length : (i + 1) / n })),
    ...ahead.map((set, i) => ({ set, x: headX + ((i + 1) / ahead.length) * (1 - headX) })),
  ]
  /** where a time since the start falls, following the same stretching */
  const xAt = (ms: number) => {
    let t0 = 0
    let w0 = 0
    for (const [i, t] of times.entries()) {
      const t1 = t - (startedAt ?? 0)
      if (ms <= t1) return (w0 + ((ms - t0) / Math.max(1, t1 - t0)) * (ends[i] - w0)) / length
      t0 = t1
      w0 = ends[i]
    }
    return (w0 + ms - t0) / length
  }

  // how high the line is after each set
  const levels: number[] = []
  for (const set of byTime) levels.push((levels.at(-1) ?? 0) + set.lift)
  const value = levels.at(-1) ?? 0
  const top = Math.max(1, (value + todo.length) * 1.08)
  const height = (v: number) => (1 - v / top) * 100
  const target: Record<string, Spot> = { head: { x: headX * 100, y: height(value) } }
  spots.forEach(({ set, x }, i) => (target[`${set.done ? 'done' : 'todo'}${set.id}`] = { x: x * 100, y: height(levels[i] ?? value) }))
  const at = useGlide(target)
  if (!n) return null

  // the line: flat through a rest, rising over the set
  const path = ['0,100']
  let px = 0
  let py = 100
  const bars = spots.map(({ set }) => {
    const { x, y } = at(`${set.done ? 'done' : 'todo'}${set.id}`)
    const gap = Math.max(0, x - px)
    if (set.done) {
      path.push(`${(x - Math.min(gap * 0.6, clock ? (WORK / length) * 100 : 100)).toFixed(2)},${py.toFixed(2)}`, `${x.toFixed(2)},${y.toFixed(2)}`)
      py = y
    }
    const from = px
    px = x
    return { set, from, x, y }
  })
  const end = at('head')
  if (!finished) path.push(`${end.x.toFixed(2)},${end.y.toFixed(2)}`)
  const line = `M${path.join('L')}`
  // neighboring sets of one exercise share a block; going back to it later starts another
  const runs: { key: number; number: number; from: number; to: number; done: boolean; ids: number[] }[] = []
  for (const { set, x } of bars) {
    const run = runs.at(-1)
    if (run?.number === set.number) {
      run.to = x
      run.done &&= set.done
      run.ids.push(set.id)
    } else runs.push({ key: set.id, number: set.number, from: run?.to ?? 0, to: x, done: set.done, ids: [set.id] })
  }
  const labels: { ms: number; x: number }[] = []
  if (clock)
    for (const ms of timeTicks(last - startedAt + resting + ahead.length * pace)) {
      const x = xAt(ms)
      if (x <= 0.86 && x - (labels.at(-1)?.x ?? -1) >= 0.16) labels.push({ ms, x })
    }

  const shown = bars.find((b) => b.set.id === picked)
  // the exercise you're reading, else the one you're on
  const lit = runs.find((r) => r.ids.includes(shown?.set.id ?? currentId ?? -1))
  const scrub = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * 100
    setPicked(bars.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a)).set.id)
  }

  const lifted = toDisplay(done.reduce((a, s) => a + s.load, 0), units.weight)
  const liftedText = `${Math.round(lifted).toLocaleString()} ${units.weight.label}`
  const better = done.filter((s) => s.trend === 'up').length
  const weaker = done.filter((s) => s.trend === 'down').length // only when asked for in Settings

  return (
    <div className={`quote${finished ? ' closed' : ''}`}>
      <div className="quote-head">
        {shown ? (
          <>
            <strong className="quote-set">{shown.set.number}. {shown.set.exercise}</strong>
            <span className={shown.set.done ? shown.set.trend : 'dim'}>{shown.set.label}: {shown.set.text}</span>
          </>
        ) : (
          <>
            {/* keyed on the count, so each finished set pops it */}
            <strong key={done.length} className="quote-value">{done.length} of {n} sets</strong>
            {lifted > 0 && <span className="dim">{liftedText} lifted</span>}
            {/* doubles as the key to the rings on the line */}
            <span className="quote-key">
              {better > 0 && <span className="up"><b className="quote-ring" aria-hidden />{better} better<span className="sr-only"> than last time</span></span>}
              {weaker > 0 && <span className="down"><b className="quote-ring" aria-hidden />{weaker} below<span className="sr-only"> last time</span></span>}
            </span>
          </>
        )}
      </div>

      <div
        className="quote-plot"
        role="img"
        aria-label={`${done.length} of ${n} sets done${better ? `, ${better} better than last time` : ''}`}
        onPointerMove={scrub}
        onPointerDown={scrub}
        onPointerUp={(e) => e.pointerType !== 'mouse' && setPicked(null)}
        onPointerCancel={() => setPicked(null)}
        onPointerLeave={() => setPicked(null)}
      >
        <div className="quote-price">
          {[0, 1 / 3, 2 / 3, 1].map((t) => <i key={t} style={{ top: `${t * 100}%` }} />)}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <defs>
              <linearGradient id="quote-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="currentColor" stopOpacity="0.35" />
                <stop offset="1" stopColor="currentColor" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path d={`${line}V100H0Z`} fill="url(#quote-fill)" />
            <path d={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {bars.map(({ set, x, y }) => set.done && (
            <b key={set.id} className={`quote-mark ${set.trend}${set.id === picked ? ' picked' : ''}`} style={{ left: `${x}%`, top: `${y}%` }} />
          ))}
          {!finished && <b key={`now${done.length}`} className={`quote-dot${done.length ? ' ping' : ''}`} style={{ left: `${end.x}%`, top: `${end.y}%` }} />}
        </div>
        {lit && <div className="quote-span" style={{ left: `${lit.from}%`, width: `${lit.to - lit.from}%` }} />}
        <div className="quote-sets" aria-hidden>
          {bars.map(({ set, from, x }) => (
            <i
              key={set.id}
              className={set.id === (shown?.set.id ?? currentId) ? 'lit' : set.done ? `done ${set.trend}` : ''}
              style={{ left: `${from}%`, width: `${x - from}%` }}
            />
          ))}
        </div>
        <div className="quote-strip" aria-hidden>
          {runs.map((r) => (
            <i key={r.key} className={r === lit ? 'lit' : r.done ? 'done' : ''} style={{ left: `${r.from}%`, width: `${r.to - r.from}%` }}>
              {r.number}
            </i>
          ))}
        </div>
        {shown && <i className="quote-cursor" style={{ left: `${shown.x}%` }} />}
      </div>
      {clock && (
        <div className="quote-times" aria-hidden>
          {labels.map(({ ms, x }) => <span key={ms} style={{ left: `${x * 100}%` }}>{tickText(ms)}</span>)}
        </div>
      )}
    </div>
  )
}
