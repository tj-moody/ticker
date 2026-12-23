// Short synthesized sounds, so there's nothing to download. On unless turned off in Settings.

const KEY = 'sounds'
export const soundsOn = () => localStorage.getItem(KEY) !== 'off'
export const setSounds = (on: boolean) => localStorage.setItem(KEY, on ? 'on' : 'off')

let ctx: AudioContext | null = null

/** Phones only allow sound that starts from a tap: call this in one before a timer needs to beep on its own. */
export function unlockSound() {
  if (!soundsOn() || typeof AudioContext === 'undefined') return null
  if (!ctx) {
    // play over the music in your headphones rather than stopping it (Safari)
    const session = (navigator as { audioSession?: { type: string } }).audioSession
    if (session) session.type = 'ambient'
    ctx = new AudioContext()
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function tone(freq: number, { at = 0, dur = 0.18, gain = 0.16, type = 'triangle' as OscillatorType, to = freq } = {}) {
  const c = unlockSound()
  if (!c) return
  const t = c.currentTime + at
  const osc = c.createOscillator()
  const vol = c.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t)
  if (to !== freq) osc.frequency.exponentialRampToValueAtTime(to, t + dur)
  vol.gain.setValueAtTime(0.0001, t)
  vol.gain.exponentialRampToValueAtTime(gain, t + 0.008)
  vol.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  osc.connect(vol).connect(c.destination)
  osc.start(t)
  osc.stop(t + dur + 0.02)
}

const thump = () => tone(170, { to: 48, dur: 0.16, gain: 0.45, type: 'sine' })
const SCALE = [0, 2, 4, 7, 9] // major pentatonic: any two notes sound fine together
const note = (step: number) => 261.63 * 2 ** (Math.floor(step / 5) + SCALE[step % 5] / 12)

/** A finished set. `progress` 0–1 through the workout: the note climbs as you go. */
export function playSet(progress: number, better: boolean) {
  const step = Math.round(progress * 9)
  thump()
  tone(note(step), { at: 0.03, dur: 0.3 })
  if (better) {
    tone(note(step + 2), { at: 0.11, dur: 0.3 })
    tone(note(step + 5), { at: 0.19, dur: 0.5, gain: 0.13 })
  }
}

export function playFinish() {
  thump()
  ;[0, 2, 3, 5, 7, 10].forEach((s, i) => tone(note(s), { at: i * 0.08, dur: i === 5 ? 0.9 : 0.3 }))
}

export const playTick = () => tone(660, { dur: 0.07, gain: 0.1 })
/** Go: a hold starts, or rest is over. */
export const playGo = () => {
  tone(660, { dur: 0.12 })
  tone(990, { at: 0.12, dur: 0.3 })
}
