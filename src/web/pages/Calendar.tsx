import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { addDays, parseDate } from '../../shared/schedule'
import { api, today, type CalendarData } from '../api'

const pad = (n: number) => String(n).padStart(2, '0')

export default function Calendar() {
  const navigate = useNavigate()
  const now = today()
  const [month, setMonth] = useState(now.slice(0, 7)) // YYYY-MM
  const first = `${month}-01`
  const gridStart = addDays(first, -new Date(parseDate(first)).getUTCDay())
  const gridEnd = addDays(gridStart, 41)

  const { data } = useQuery({
    queryKey: ['calendar', gridStart, gridEnd],
    queryFn: () => api.get<CalendarData>(`/calendar?from=${gridStart}&to=${gridEnd}`),
  })

  const shift = (n: number) => {
    const [y, m] = month.split('-').map(Number)
    const d = new Date(Date.UTC(y, m - 1 + n, 1))
    setMonth(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`)
  }

  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))
  const label = new Date(parseDate(first)).toLocaleString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })

  return (
    <section className="stack">
      <div className="row">
        <button className="ghost" onClick={() => shift(-1)}>←</button>
        <strong style={{ minWidth: '9em', textAlign: 'center' }}>{label}</strong>
        <button className="ghost" onClick={() => shift(1)}>→</button>
        <button className="ghost" onClick={() => setMonth(now.slice(0, 7))}>Today</button>
      </div>
      <div className="cal">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="head">{d}</div>)}
        {cells.map((d) => {
          const logged = data?.workouts.filter((w) => w.date === d) ?? []
          const planned = data?.scheduled.find((s) => s.date === d)?.programDayIds ?? []
          const cls = [d.slice(0, 7) !== month && 'out', d === now && 'today'].filter(Boolean).join(' ')
          return (
            <div key={d} className={cls}>
              <div className="date">{Number(d.slice(8))}</div>
              {logged.map((w) => (
                <button key={w.id} className="linklike logged" style={{ display: 'block', color: 'var(--text)' }} onClick={() => navigate(`/workouts/${w.id}`)}>
                  ✓ {w.programDayId != null ? data?.days[w.programDayId] : 'Workout'}
                </button>
              ))}
              {logged.length === 0 && planned.map((id) => <div key={id} className="planned">{data?.days[id]}</div>)}
            </div>
          )
        })}
      </div>
    </section>
  )
}
