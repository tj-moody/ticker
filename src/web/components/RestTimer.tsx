import { useEffect, useRef, useState } from 'react'

const TARGETS = [60, 90, 120, 180]
const KEY_START = 'rest.start'
const KEY_TARGET = 'rest.target'

export const fmtDuration = (sec: number) => {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

/** Start (or restart) the rest timer. Persisted so a reload keeps it. */
export function startRest() {
  sessionStorage.setItem(KEY_START, String(Date.now()))
  window.dispatchEvent(new Event('rest:start'))
}

/** Stop and hide the rest timer (e.g. workout finished). */
export function stopRest() {
  sessionStorage.removeItem(KEY_START)
  window.dispatchEvent(new Event('rest:stop'))
}

/** Bar pinned to the bottom of the screen while resting after a set. */
export function RestTimer() {
  const [start, setStart] = useState<number | null>(() => Number(sessionStorage.getItem(KEY_START)) || null)
  const [target, setTarget] = useState(() => Number(localStorage.getItem(KEY_TARGET)) || 90)
  const now = useNow(250)
  const buzzed = useRef(false)

  useEffect(() => {
    const onStart = () => {
      buzzed.current = false
      setStart(Number(sessionStorage.getItem(KEY_START)))
    }
    const onStop = () => setStart(null)
    window.addEventListener('rest:start', onStart)
    window.addEventListener('rest:stop', onStop)
    return () => {
      window.removeEventListener('rest:start', onStart)
      window.removeEventListener('rest:stop', onStop)
    }
  }, [])

  const elapsed = start ? (now - start) / 1000 : 0
  const done = elapsed >= target

  useEffect(() => {
    if (start && done && !buzzed.current) {
      buzzed.current = true
      navigator.vibrate?.([200, 100, 200])
    }
  }, [start, done])

  const stop = () => {
    sessionStorage.removeItem(KEY_START)
    setStart(null)
  }
  // auto-dismiss if left running a long time (e.g. workout abandoned)
  const stale = elapsed > 30 * 60
  useEffect(() => {
    if (stale) stop()
  }, [stale])

  if (!start || stale) return null

  return (
    <div className={`rest-bar${done ? ' done' : ''}`}>
      <div className="rest-progress" style={{ width: `${Math.min(100, (elapsed / target) * 100)}%` }} />
      <div className="rest-content">
        <span className="rest-time">{fmtDuration(elapsed)}</span>
        <span className="dim">/ {fmtDuration(target)}</span>
        <span style={{ marginLeft: 'auto' }} />
        {TARGETS.map((t) => (
          <button
            key={t}
            className={`chip small${t === target ? ' selected' : ''}`}
            onClick={() => {
              setTarget(t)
              localStorage.setItem(KEY_TARGET, String(t))
            }}
          >
            {t < 120 ? `${t}s` : `${t / 60}m`}
          </button>
        ))}
        <button className="ghost" onClick={stop} aria-label="Dismiss rest timer">×</button>
      </div>
    </div>
  )
}
