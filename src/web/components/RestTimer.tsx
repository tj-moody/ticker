import { useEffect, useRef, useState } from 'react'
import { playGo } from '../sound'
import { usePrefs } from '../units'

const KEY_START = 'rest.start'
const KEY_EXTRA = 'rest.extra' // seconds added with "+30 s"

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

const read = (k: string) => Number(sessionStorage.getItem(k)) || 0
const changed = () => window.dispatchEvent(new Event('rest:change'))

/** Start (or restart) the rest timer. Persisted so a reload keeps it. */
export function startRest() {
  sessionStorage.setItem(KEY_START, String(Date.now()))
  sessionStorage.removeItem(KEY_EXTRA)
  changed()
}

/** Stop the rest timer (rest skipped, workout finished). */
export function stopRest() {
  sessionStorage.removeItem(KEY_START)
  sessionStorage.removeItem(KEY_EXTRA)
  changed()
}

/** Rest longer this time. */
export function extendRest(sec: number) {
  sessionStorage.setItem(KEY_EXTRA, String(read(KEY_EXTRA) + sec))
  changed()
}

/**
 * The rest since the last set. `resting` until the target from Settings is up
 * (it buzzes and chimes then); after that `elapsed` keeps counting until the next set.
 */
export function useRest() {
  const [{ start, extra }, setState] = useState(() => ({ start: read(KEY_START), extra: read(KEY_EXTRA) }))
  const base = usePrefs().data?.restSec ?? 90
  const target = base + extra
  const now = useNow(250)
  const buzzedFor = useRef(0)

  useEffect(() => {
    const sync = () => setState({ start: read(KEY_START), extra: read(KEY_EXTRA) })
    window.addEventListener('rest:change', sync)
    return () => window.removeEventListener('rest:change', sync)
  }, [])

  // `now` can be a tick older than a start that just happened
  const elapsed = start ? Math.max(0, (now - start) / 1000) : 0
  const over = base > 0 && start > 0 && elapsed >= target
  const stale = elapsed > 30 * 60 // workout abandoned

  useEffect(() => {
    // no buzz when reopening the page long after the rest ended
    if (over && buzzedFor.current !== start && elapsed < target + 5) {
      buzzedFor.current = start
      navigator.vibrate?.([200, 100, 200])
      playGo()
    }
  }, [over, start, elapsed, target])

  const live = base > 0 && start > 0 && !stale
  return { resting: live && !over, over: live && over, elapsed, remaining: Math.max(0, target - elapsed), target }
}
