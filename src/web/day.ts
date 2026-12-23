import { useQuery } from '@tanstack/react-query'
import { addDays, parseDate } from '../shared/schedule'
import { api, today, type CalendarData, type LogSummary } from './api'
import { shortDate } from './components/LogList'

/** Today's schedule, what's been logged against it, and what comes next. */
export function useDay() {
  const date = today()
  const weekStart = addDays(date, -new Date(parseDate(date)).getUTCDay())
  // this week, and two weeks ahead to find the next workout
  const { data: cal } = useQuery({
    queryKey: ['calendar', weekStart, addDays(date, 13)],
    queryFn: () => api.get<CalendarData>(`/calendar?from=${weekStart}&to=${addDays(date, 13)}`),
  })
  const { data: recent = [] } = useQuery({ queryKey: ['logs'], queryFn: () => api.get<LogSummary[]>('/logs') })

  const planned = (cal?.scheduled[date] ?? []).filter((e) => e.workoutId != null)
  const doneToday = recent.filter((w) => w.date === date && w.finishedAt)
  const allDone = planned.length > 0 && planned.every((e) => doneToday.some((l) => l.workoutId === e.workoutId))

  const todo = planned.filter((e) => !recent.some((l) => l.date === date && l.workoutId === e.workoutId))

  const nextDate = Array.from({ length: 13 }, (_, i) => addDays(date, i + 1)).find((d) => cal?.scheduled[d]?.some((e) => e.workoutId != null))
  const nextNames = nextDate ? cal!.scheduled[nextDate].flatMap((e) => (e.workoutId == null ? [] : [cal!.workouts[e.workoutId]])) : []
  /** "Next up: Upper A, tomorrow." */
  const next = nextDate ? `Next up: ${nextNames.join(' and ')}, ${nextDate === addDays(date, 1) ? 'tomorrow' : shortDate(nextDate)}.` : null

  return { date, weekStart, cal, recent, planned, doneToday, allDone, todo, next }
}
