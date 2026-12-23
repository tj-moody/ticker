import { useQuery } from '@tanstack/react-query'
import { api } from './api'

// Everything is stored in kg and meters; these convert at the edges (inputs,
// summaries, charts) to the user's display units.

export type Prefs = { units: 'kg' | 'lb'; distanceUnits: 'metric' | 'imperial'; isAdmin?: boolean; email?: string | null; restSec?: number; showWeaker?: boolean }

export interface Unit {
  label: string
  /** stored (kg / m) per one display unit */
  factor: number
}

const KG: Unit = { label: 'kg', factor: 1 }
const LB: Unit = { label: 'lb', factor: 0.45359237 }
const M: Unit = { label: 'm', factor: 1 }
const YD: Unit = { label: 'yd', factor: 0.9144 }
const KM: Unit = { label: 'km', factor: 1000 }
const MI: Unit = { label: 'mi', factor: 1609.344 }

/** stored -> display, rounded so 225 lb round-trips as 225 */
export const toDisplay = (v: number, u: Unit) => +(v / u.factor).toFixed(2)
export const fromDisplay = (v: number, u: Unit) => v * u.factor

export function unitsFor(p: Prefs) {
  const imperial = p.distanceUnits === 'imperial'
  return {
    prefs: p,
    weight: p.units === 'lb' ? LB : KG,
    /** m/yd for short efforts (sprints, carries), km/mi for exercises marked long distance */
    distance: (e?: { longDistance?: boolean } | null): Unit =>
      e?.longDistance ? (imperial ? MI : KM) : imperial ? YD : M,
  }
}
export type Units = ReturnType<typeof unitsFor>

const DEFAULT: Prefs = { units: 'kg', distanceUnits: 'metric' }

export function usePrefs() {
  return useQuery({ queryKey: ['me'], queryFn: () => api.get<Prefs>('/me'), staleTime: Infinity })
}

export function useUnits(): Units {
  return unitsFor(usePrefs().data ?? DEFAULT)
}
