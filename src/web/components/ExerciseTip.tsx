import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { Exercise } from '../api'
import { ExerciseHowTo, ExerciseThumb } from './ExerciseImages'
import { Sheet } from './Sheet'

/**
 * An exercise's photo and name that explain themselves: hover for the plan's
 * note, photos and steps; tap or press Enter for the same in a sheet.
 */
export function ExerciseTip({ exercise, notes }: { exercise: Exercise; notes?: string | null }) {
  const [tip, setTip] = useState(false)
  const [sheet, setSheet] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const timer = useRef<number>(undefined)
  const id = useId()

  const later = (open: boolean, ms: number) => {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setTip(open), ms)
  }
  useEffect(() => () => clearTimeout(timer.current), [])

  // in the top layer, so the card can't be cut off; under the name, or over it when there's no room
  useLayoutEffect(() => {
    const el = card.current
    if (!tip || !el || !button.current) return
    el.showPopover()
    const at = button.current.getBoundingClientRect()
    const below = innerHeight - at.bottom - 16
    const above = at.top - 16
    const up = el.offsetHeight > below && above > below
    el.style.maxHeight = `${up ? above : below}px`
    el.style.left = `${Math.max(8, Math.min(at.left, innerWidth - el.offsetWidth - 8))}px`
    el.style.top = `${up ? at.top - 8 - el.offsetHeight : at.bottom + 8}px`
    const close = (e: Event) => !(e.target instanceof Node && el.contains(e.target)) && setTip(false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setTip(false)
    addEventListener('scroll', close, true)
    addEventListener('keydown', key)
    return () => {
      removeEventListener('scroll', close, true)
      removeEventListener('keydown', key)
    }
  }, [tip])

  const face = (
    <>
      <ExerciseThumb exercise={exercise} />
      <span>{exercise.name}</span>
    </>
  )
  if (!notes && !exercise.images.length && !exercise.instructions.length) return face

  const content = (
    <>
      {notes && <p className="tip-note">{notes}</p>}
      <ExerciseHowTo exercise={exercise} />
    </>
  )
  const mouse = (open: boolean, ms: number) => (e: PointerEvent) => e.pointerType === 'mouse' && !sheet && later(open, ms)
  return (
    <>
      {/* the card counts as part of this, and the short wait lets the pointer cross over to it */}
      <div className="tip-anchor" onPointerEnter={mouse(true, 200)} onPointerLeave={mouse(false, 150)}>
        <button
          ref={button}
          className="tip-name"
          aria-label={`How to do ${exercise.name}`}
          aria-describedby={tip ? id : undefined}
          onClick={() => {
            clearTimeout(timer.current)
            setTip(false)
            setSheet(true)
          }}
        >
          {face}
        </button>
        {tip && <div ref={card} id={id} role="tooltip" popover="manual" className="tip-card">{content}</div>}
      </div>
      {sheet && <Sheet title={exercise.name} onClose={() => setSheet(false)}>{content}</Sheet>}
    </>
  )
}
