import { useEffect, useRef } from 'react'

export type Hit = {
  /** changes with every hit, so each one plays */
  id: number
  size: 'set' | 'better' | 'finish'
  /** floats up: "+5 lb" */
  text?: string
}

const COUNT = { set: 14, better: 30, finish: 70 }

/**
 * The payoff for finishing a set: the panel kicks and a spray of little bars
 * flies up toward the chart. More of it for beating last time, most for
 * finishing. Wraps the stage; stays out of the way of taps.
 */
export function Juice({ hit, children }: { hit: Hit | null; children: React.ReactNode }) {
  const wrap = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = wrap.current
    const host = layer.current
    if (!hit || !el || !host || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const big = hit.size !== 'set'
    el.animate(
      [
        { transform: 'scale(1)' },
        { transform: `scale(${big ? 0.95 : 0.97})`, offset: 0.18 },
        { transform: `scale(${big ? 1.025 : 1.012}) rotate(${big ? 0.5 : 0}deg)`, offset: 0.5 },
        { transform: 'scale(1)' },
      ],
      { duration: big ? 420 : 300, easing: 'ease-out' },
    )

    const { width, height } = el.getBoundingClientRect()
    // from the Done button, or the middle when the stage is just a message
    const from = { x: width / 2, y: Math.max(height * 0.5, height - 100) }
    const colors = hit.size === 'set' ? ['--go', '--text'] : ['--go', '--rest', '--text']
    for (let i = 0; i < COUNT[hit.size]; i++) {
      const bit = document.createElement('i')
      const w = 5 + Math.random() * 5
      bit.style.cssText = `width:${w}px;height:${w * (1.5 + Math.random() * 2)}px;background:var(${colors[i % colors.length]})`
      host.append(bit)
      const vx = (Math.random() - 0.5) * width * 2.2
      const vy = -(500 + Math.random() * (big ? 900 : 500))
      const spin = (Math.random() - 0.5) * 900
      const life = 0.65 + Math.random() * (big ? 0.6 : 0.3)
      // thrown, then gravity
      const frames = Array.from({ length: 9 }, (_, k) => {
        const t = (k / 8) * life
        return {
          transform: `translate(${from.x + (Math.random() - 0.5) * 4 + vx * t * 0.8}px, ${from.y + vy * t + 1100 * t * t}px) rotate(${spin * t}deg)`,
          opacity: k < 6 ? 1 : (8 - k) / 3,
        }
      })
      bit.animate(frames, { duration: life * 1000, fill: 'forwards' }).onfinish = () => bit.remove()
    }
    if (hit.text) {
      const label = document.createElement('strong')
      label.textContent = hit.text
      host.append(label)
      label.animate(
        [
          { transform: 'translate(-50%, 40px) scale(0.4)', opacity: 0 },
          { transform: 'translate(-50%, 0) scale(1.15)', opacity: 1, offset: 0.2 },
          { transform: 'translate(-50%, -8px) scale(1)', opacity: 1, offset: 0.7 },
          { transform: 'translate(-50%, -70px) scale(0.9)', opacity: 0 },
        ],
        { duration: 1100, easing: 'ease-out', fill: 'forwards' },
      ).onfinish = () => label.remove()
    }
    return () => host.replaceChildren()
  }, [hit])

  return (
    <div className="juice">
      <div ref={wrap}>{children}</div>
      <div className="juice-bits" ref={layer} aria-hidden />
    </div>
  )
}
