import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../api'
import { usePrefs, type Prefs } from '../units'

const OPTIONS = {
  units: [
    ['kg', 'kg'],
    ['lb', 'lb'],
  ],
  distanceUnits: [
    ['metric', 'm / km'],
    ['imperial', 'yd / mi'],
  ],
} as const

export default function Settings() {
  const qc = useQueryClient()
  const { data: prefs } = usePrefs()
  const save = useMutation({
    mutationFn: (p: Partial<Prefs>) => api.patch<Prefs>('/me', p),
    onSuccess: (p) => qc.setQueryData(['me'], p),
  })
  if (!prefs) return <p className="dim">Loading…</p>

  const row = (key: 'units' | 'distanceUnits', label: string) => (
    <div className="row">
      <span style={{ minWidth: 80 }}>{label}</span>
      {OPTIONS[key].map(([v, text]) => (
        <button key={v} className={`chip${prefs[key] === v ? ' selected' : ''}`} onClick={() => save.mutate({ [key]: v })}>
          {text}
        </button>
      ))}
    </div>
  )
  return (
    <div className="stack">
      <h2>Units</h2>
      {row('units', 'Weight')}
      {row('distanceUnits', 'Distance')}
      <p className="dim small-text" style={{ margin: 0 }}>
        Display only: everything is stored in kg and meters, so switching never changes your history. Exercises marked
        “long distance” (runs, rows) use km / mi; others use m / yd.
      </p>
      {save.error && <span className="error">{save.error.message}</span>}
      <h2>Account</h2>
      <div className="row">
        <span>{prefs.email ?? 'Local dev (no sign-in)'}</span>
        {prefs.isAdmin && <span className="dim">· admin</span>}
        <span style={{ marginLeft: 'auto' }} />
        {/* Cloudflare Access's own sign-out: clears its session cookie */}
        {prefs.email && <a href="/cdn-cgi/access/logout">Sign out</a>}
      </div>
    </div>
  )
}
