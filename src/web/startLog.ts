import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { api, type CalendarData, type LogFull, type WorkoutListItem } from './api'

/** What to start: a workout from the library (null = freestyle) and, if it fulfils a schedule, the program. */
export type StartPick = { workoutId: number | null; programId: number | null }

/** Start a log on `date` and open it. */
export function useStartLog(date: string, onStarted?: () => void) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: (p: StartPick) => api.post<LogFull>('/logs', { date, ...p }),
    onSuccess: (l) => {
      qc.invalidateQueries({ queryKey: ['logs'] })
      qc.invalidateQueries({ queryKey: ['calendar'] })
      onStarted?.()
      navigate(`/logs/${l.id}`)
    },
  })
}

/**
 * Menu choices for starting something on a date: that day's scheduled
 * workouts first, then the rest of the library, then freestyle. Values encode
 * a StartPick so a scheduled workout is logged against its program.
 */
export function startChoices(date: string, cal: CalendarData | undefined, library: WorkoutListItem[]) {
  const entries = (cal?.scheduled[date] ?? []).filter((e) => e.workoutId != null)
  const out: { value: string; label: string }[] = entries.map((e) => ({
    value: encodePick({ workoutId: e.workoutId, programId: e.programId }),
    label: cal!.workouts[e.workoutId!] ?? 'Workout',
  }))
  const scheduledIds = new Set(entries.map((e) => e.workoutId))
  for (const w of library) if (!scheduledIds.has(w.id)) out.push({ value: encodePick({ workoutId: w.id, programId: null }), label: w.name })
  out.push({ value: encodePick({ workoutId: null, programId: null }), label: 'Empty workout' })
  return out
}

export const encodePick = (p: StartPick) => `${p.workoutId ?? ''}:${p.programId ?? ''}`
export const decodePick = (v: string): StartPick => {
  const [w, p] = v.split(':')
  return { workoutId: w ? Number(w) : null, programId: p ? Number(p) : null }
}
