import { useEffect, useRef, useState } from 'react'
import { playGo, playTick, unlockSound } from '../sound'

const READY = 5 // seconds to put the phone down and get into position

type Run = { phase: 'ready' | 'going'; side: number; since: number }

/**
 * Times a set so you don't have to touch the phone: get ready, then a
 * countdown from the planned seconds, once per side. With no target it counts
 * up like a stopwatch until you stop it.
 */
export function useHold({ target, sides, onTime, onComplete }: {
  target: number | null
  sides: number
  /** you stopped it yourself, after this many seconds */
  onTime: (sec: number) => void
  /** ran the full time, on every side */
  onComplete: () => void
}) {
  const [run, setRun] = useState<Run | null>(null)
  const [now, setNow] = useState(0)
  const latest = useRef({ target, sides, onComplete })
  latest.current = { target, sides, onComplete }

  useEffect(() => {
    if (!run) return
    // the screen going dark would pause the countdown
    let lock: WakeLockSentinel | undefined
    let over = false
    navigator.wakeLock?.request('screen').then((l) => (over ? void l.release() : (lock = l)), () => {})
    let ticked = -1
    const step = () => {
      const t = Date.now()
      const { target, sides, onComplete } = latest.current
      const length = run.phase === 'ready' ? READY : target
      const left = length ? length - (t - run.since) / 1000 : Infinity
      setNow(t)
      if (left > 0) {
        const s = Math.ceil(left)
        if (s <= 3 && s !== ticked) {
          ticked = s
          playTick()
        }
        return
      }
      clearInterval(timer) // each phase ends once
      navigator.vibrate?.(run.phase === 'ready' ? 80 : [200, 100, 200])
      if (run.phase === 'ready') {
        playGo()
        setRun({ phase: 'going', side: run.side, since: t })
      } else if (run.side < sides) {
        playGo()
        setRun({ phase: 'ready', side: run.side + 1, since: t })
      } else {
        setRun(null)
        onComplete()
      }
    }
    const timer = setInterval(step, 100)
    return () => {
      over = true
      clearInterval(timer)
      void lock?.release()
    }
  }, [run])

  const elapsed = run ? Math.max(0, (now - run.since) / 1000) : 0
  const length = run?.phase === 'ready' ? READY : target
  return {
    run,
    /** what the big clock says */
    seconds: length ? Math.ceil(Math.max(0, length - elapsed)) : Math.floor(elapsed),
    /** 0–1 through the hold */
    progress: run?.phase === 'going' && target ? Math.min(1, elapsed / target) : 0,
    start: () => {
      unlockSound()
      setNow(Date.now())
      setRun({ phase: 'ready', side: 1, since: Date.now() })
    },
    stop: () => {
      if (!run) return
      // a double tap on Start mustn't cancel it
      if (run.phase === 'ready' && run.side === 1 && elapsed < 0.6) return
      if (run.phase === 'going' && elapsed >= 1) {
        onTime(Math.round(elapsed))
        // the other side gets the same time
        if (run.side < sides) return setRun({ phase: 'ready', side: run.side + 1, since: Date.now() })
      }
      setRun(null)
    },
  }
}
