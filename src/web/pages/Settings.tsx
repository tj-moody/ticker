import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { api } from '../api'
import { playSet, setSounds, soundsOn } from '../sound'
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
  const [sounds, setSoundsState] = useState(soundsOn)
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
    <div className="stack settings">
      <h1>Settings</h1>
      <h2>Units</h2>
      {row('units', 'Weight')}
      {row('distanceUnits', 'Distance')}
      <p className="dim small-text" style={{ margin: 0 }}>
        Display only: everything is stored in kg and meters, so switching never changes your history. Exercises marked
        “long distance” (runs, rows) use km / mi; others use m / yd.
      </p>
      <h2>Rest timer</h2>
      <div className="row">
        <span style={{ minWidth: 80 }}>After a set</span>
        {[0, 60, 90, 120, 150, 180, 240].map((sec) => (
          <button key={sec} className={`chip${(prefs.restSec ?? 90) === sec ? ' selected' : ''}`} onClick={() => save.mutate({ restSec: sec })}>
            {sec === 0 ? 'Off' : sec % 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : `${sec / 60} min`}
          </button>
        ))}
      </div>
      <p className="dim small-text" style={{ margin: 0 }}>
        {prefs.restSec === 0
          ? 'No rest timer: Done goes straight to the next set.'
          : 'Starts when you tap Done on a set (not the last one), then buzzes and chimes when time is up.'}
      </p>
      {save.error && <span className="error">{save.error.message}</span>}
      <h2>Compared with last time</h2>
      <div className="row">
        <span style={{ minWidth: 80 }}>Show</span>
        {([false, true] as const).map((on) => (
          <button key={String(on)} className={`chip${(prefs.showWeaker ?? false) === on ? ' selected' : ''}`} onClick={() => save.mutate({ showWeaker: on })}>
            {on ? 'Better and weaker sets' : 'Better sets only'}
          </button>
        ))}
      </div>
      <p className="dim small-text" style={{ margin: 0 }}>
        {prefs.showWeaker ? 'Sets below last time are marked in red.' : 'Sets below last time just count as done.'}
      </p>
      <h2>Sounds</h2>
      <div className="row">
        <span style={{ minWidth: 80 }}>In workouts</span>
        {([true, false] as const).map((on) => (
          <button
            key={String(on)}
            className={`chip${sounds === on ? ' selected' : ''}`}
            onClick={() => {
              setSounds(on)
              setSoundsState(on)
              if (on) playSet(0.4, true)
            }}
          >
            {on ? 'On' : 'Off'}
          </button>
        ))}
      </div>
      <p className="dim small-text" style={{ margin: 0 }}>For finished sets and timers. Saved on this device.</p>
      <Backup />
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

// v2 has `logs`; v1 files kept logged sessions under `workouts`
type BackupSummary = { exportedAt: string; version: number; programs: unknown[]; workouts: unknown[]; logs?: unknown[]; exercises: unknown[] }

async function downloadBackup(prefix = 'ticker-backup') {
  const data = await api.get<{ exportedAt: string }>('/backup/export')
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${prefix}-${data.exportedAt.slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}

function Backup() {
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const download = useMutation({ mutationFn: () => downloadBackup() })
  const restore = useMutation({
    mutationFn: async (file: File) => {
      let data: BackupSummary & { format?: string }
      try {
        data = JSON.parse(await file.text())
      } catch {
        throw new Error('That file isn\'t valid JSON.')
      }
      if (data.format !== 'ticker.backup') throw new Error('That isn\'t a ticker backup file.')
      const when = new Date(data.exportedAt).toLocaleString()
      const ok = confirm(
        `Restore the backup from ${when}?\n\n` +
          `${data.programs.length} programs, ${data.version >= 2 ? `${data.workouts.length} workouts, ${data.logs?.length ?? 0} logs` : `${data.workouts.length} logs`}, ${data.exercises.length} custom exercises.\n\n` +
          `This REPLACES everything in your account. A backup of your current data downloads first, so you can undo.`,
      )
      if (!ok) return null
      await downloadBackup('ticker-before-restore')
      return api.post<{ programs: number; workouts: number; logs: number }>('/backup/import', data)
    },
    onSuccess: (r) => {
      if (!r) return
      qc.invalidateQueries() // everything changed
      setMsg(`Restored ${r.programs} programs, ${r.workouts} workouts and ${r.logs} logs.`)
    },
    onSettled: () => {
      if (input.current) input.current.value = ''
    },
  })
  const err = download.error ?? restore.error
  return (
    <>
      <h2>Backup</h2>
      <div className="row">
        <button className="chip" onClick={() => download.mutate()} disabled={download.isPending}>
          {download.isPending ? 'Preparing…' : 'Download backup'}
        </button>
        <button className="chip" onClick={() => input.current?.click()} disabled={restore.isPending}>
          {restore.isPending ? 'Restoring…' : 'Restore from file…'}
        </button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            setMsg(null)
            if (f) restore.mutate(f)
          }}
        />
      </div>
      {msg && <span className="small-text">{msg}</span>}
      {err && <span className="error">{err.message}</span>}
    </>
  )
}
