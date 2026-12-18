import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useParams } from 'react-router'
import { api, today, type Exercise, type ProgramDay, type ProgramFull, type SetValues } from '../api'
import { SetsEditor } from '../components/SetsEditor'
import { ExercisePicker } from '../components/ExercisePicker'
import { useExercises } from './Exercises'
import { ExerciseThumb } from '../components/ExerciseImages'
import { addDays, parseDate, scheduledOn } from '../../shared/schedule'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export default function ProgramDetail() {
  const id = Number(useParams().id)
  const qc = useQueryClient()
  const key = ['program', id]
  const { data: p, error } = useQuery({ queryKey: key, queryFn: () => api.get<ProgramFull>(`/programs/${id}`) })
  const [dayName, setDayName] = useState('')
  const refresh = () => {
    qc.invalidateQueries({ queryKey: key })
    qc.invalidateQueries({ queryKey: ['calendar'] })
  }
  const addDay = useMutation({
    mutationFn: () => api.post(`/programs/${id}/days`, { name: dayName }),
    onSuccess: () => { setDayName(''); refresh() },
  })

  if (error) return <p className="error">{error.message}</p>
  if (!p) return <p className="dim">Loading…</p>
  return (
    <section className="stack">
      <div className="row">
        <h2 style={{ margin: 0 }}>{p.name}</h2>
        <span style={{ marginLeft: 'auto' }} />
        <ExportButtons programId={p.id} name={p.name} />
      </div>
      <h4>Days</h4>
      {p.days.map((d) => <DayEditor key={d.id} day={d} onSaved={refresh} />)}
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (dayName.trim()) addDay.mutate() }}>
        <input placeholder="New day, e.g. Upper A" value={dayName} onChange={(e) => setDayName(e.target.value)} />
        <button className="chip" type="submit" disabled={!dayName.trim()}>Add day</button>
      </form>
      <h4>Schedule</h4>
      <ScheduleEditor key={p.id + p.scheduleKind + p.slots.length} program={p} onSaved={refresh} />
    </section>
  )
}

type DraftSet = SetValues
type DraftItem = { exerciseId: number; notes: string | null; sets: DraftSet[] }

const blankSet = (e?: Exercise): DraftSet => ({
  reps: e?.tracksReps ? 8 : null,
  weight: null,
  durationSec: e?.tracksTime ? 30 : null,
  distanceM: e?.tracksDistance ? (e.longDistance ? 5000 : 20) : null,
  perSide: e?.perSideDefault ?? false,
  rpe: null,
})

function DayEditor({ day, onSaved }: { day: ProgramDay; onSaved: () => void }) {
  const { data: all = [] } = useExercises()
  const byId = new Map(all.map((e) => [e.id, e]))
  const initial = (): DraftItem[] =>
    day.exercises.map((e) => ({
      exerciseId: e.exerciseId,
      notes: e.notes,
      // plans don't carry weight; it's pre-filled from history when logging
      sets: e.sets.map(({ reps, durationSec, distanceM, perSide, rpe }) => ({ reps, weight: null, durationSec, distanceM, perSide, rpe })),
    }))
  const [items, setItems] = useState<DraftItem[]>(initial)
  const [dirty, setDirty] = useState(false)
  const update = (next: DraftItem[]) => { setItems(next); setDirty(true) }

  const save = useMutation({
    mutationFn: () => api.put(`/days/${day.id}/exercises`, items),
    onSuccess: () => { setDirty(false); onSaved() },
  })
  const remove = useMutation({ mutationFn: () => api.del(`/days/${day.id}`), onSuccess: onSaved })

  return (
    <div className="card day-card">
      <div className="row day-head">
        <strong>{day.name}</strong>
        <span className="dim small-text">{items.length} exercise{items.length === 1 ? '' : 's'}</span>
        <span style={{ marginLeft: 'auto' }} />
        {dirty && (
          <button className="chip small primary" onClick={() => save.mutate()} disabled={save.isPending}>
            Save
          </button>
        )}
        <button className="linklike dim" onClick={() => confirm(`Delete ${day.name}?`) && remove.mutate()}>delete day</button>
      </div>
      <div className="plan-list">
        {items.map((item, i) => {
          const ex = byId.get(item.exerciseId)
          const setItem = (it: DraftItem) => update(items.map((x, j) => (j === i ? it : x)))
          return (
            <div key={`${i}-${item.exerciseId}`} className="plan-row">
              <div className="plan-name">
                {ex && <ExerciseThumb exercise={ex} />}
                <span>{ex?.name ?? `#${item.exerciseId}`}</span>
              </div>
              <div className="prescription">
                {ex && <SetsEditor exercise={ex} sets={item.sets} blank={() => blankSet(ex)} onChange={(sets) => setItem({ ...item, sets })} />}
              </div>
              <button className="icon-btn" title="Remove from day" aria-label={`Remove ${ex?.name ?? 'exercise'}`} onClick={() => update(items.filter((_, j) => j !== i))}>
                ×
              </button>
            </div>
          )
        })}
      </div>
      <div className="plan-add">
        <ExercisePicker onPick={(e) => update([...items, { exerciseId: e.id, notes: null, sets: [blankSet(e), blankSet(e), blankSet(e)] }])} />
      </div>
      {save.error && <span className="error">{save.error.message}</span>}
    </div>
  )
}

function ScheduleEditor({ program, onSaved }: { program: ProgramFull; onSaved: () => void }) {
  const [kind, setKind] = useState(program.scheduleKind)
  const [anchor, setAnchor] = useState(program.scheduleAnchor ?? today())
  // weekly: one day per weekday in this editor (schema allows several)
  const [week, setWeek] = useState<(number | null)[]>(() =>
    WEEKDAYS.map((_, i) => program.scheduleKind === 'weekly' ? program.slots.find((s) => s.position === i)?.programDayId ?? null : null),
  )
  const [cycle, setCycle] = useState<(number | null)[]>(() =>
    program.scheduleKind === 'cycle'
      ? [...program.slots].sort((a, b) => a.position - b.position).map((s) => s.programDayId)
      : program.days.map((d) => d.id),
  )

  const save = useMutation({
    mutationFn: () =>
      api.put(`/programs/${program.id}/schedule`, {
        kind,
        anchor: kind === 'cycle' ? anchor : null,
        slots: (kind === 'weekly' ? week : cycle).map((programDayId, position) => ({ position, programDayId })),
      }),
    onSuccess: () => {
      setSavedSnap(snapshot())
      onSaved()
    },
  })

  const slots = kind === 'weekly' ? week : cycle
  const snapshot = () => JSON.stringify({ kind, anchor: kind === 'cycle' ? anchor : null, slots })
  const [savedSnap, setSavedSnap] = useState(snapshot) // what's on the server, as this editor sees it
  const dirty = snapshot() !== savedSnap

  const dayName = (id: number | null) => (id == null ? 'Rest' : program.days.find((d) => d.id === id)?.name ?? '?')
  const tile = (label: string, v: number | null, onChange: (v: number | null) => void, onRemove?: () => void) => (
    <div className={`slot${v == null ? ' rest' : ''}`} key={label}>
      <span className="slot-label">{label}</span>
      <select value={v ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} aria-label={label}>
        <option value="">Rest</option>
        {program.days.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
      {onRemove && (
        <button className="slot-remove" title="Remove this day from the cycle" aria-label={`Remove ${label}`} onClick={onRemove}>×</button>
      )}
    </div>
  )

  // what the next week actually looks like with the unsaved settings
  const start = today()
  const preview = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i)
    const ids = scheduledOn(date, { kind, anchor: kind === 'cycle' ? anchor : null, slots: slots.map((programDayId, position) => ({ position, programDayId })) })
    const wd = WEEKDAYS[new Date(parseDate(date)).getUTCDay()]
    return { date, wd: i === 0 ? 'Today' : wd, name: ids.length ? ids.map(dayName).join(' + ') : 'Rest', rest: !ids.length }
  })

  return (
    <div className="card stack">
      <div className="segmented" role="tablist">
        <button role="tab" aria-selected={kind === 'weekly'} className={kind === 'weekly' ? 'on' : ''} onClick={() => setKind('weekly')}>Weekly</button>
        <button role="tab" aria-selected={kind === 'cycle'} className={kind === 'cycle' ? 'on' : ''} onClick={() => setKind('cycle')}>Repeating cycle</button>
      </div>
      {kind === 'weekly' ? (
        <div className="slot-grid">{WEEKDAYS.map((w, i) => tile(w, week[i], (v) => setWeek(week.map((x, j) => (j === i ? v : x)))))}</div>
      ) : (
        <>
          <div className="slot-grid">
            {cycle.map((v, i) =>
              tile(
                `Day ${i + 1}`,
                v,
                (nv) => setCycle(cycle.map((x, j) => (j === i ? nv : x))),
                cycle.length > 1 ? () => setCycle(cycle.filter((_, j) => j !== i)) : undefined,
              ),
            )}
            <button className="slot slot-add" onClick={() => setCycle([...cycle, null])} title="Add a day to the cycle">+ day</button>
          </div>
          <div className="row dim small-text">
            <span>Day 1 falls on</span>
            <input type="date" value={anchor} onChange={(e) => setAnchor(e.target.value)} />
            <span>· repeats every {cycle.length} day{cycle.length === 1 ? '' : 's'}</span>
          </div>
        </>
      )}
      <div className="dim small-text preview-caption">Next 7 days{dirty ? ' (with unsaved changes)' : ''}, before any calendar changes</div>
      <div className="week-preview" aria-label="Next 7 days">
        {preview.map((p) => (
          <div key={p.date} className={p.rest ? 'rest' : ''}>
            <span className="slot-label">{p.wd}</span>
            <span>{p.name}</span>
          </div>
        ))}
      </div>
      <div className="row">
        {dirty ? (
          <button className="chip primary" onClick={() => save.mutate()} disabled={save.isPending}>Save schedule</button>
        ) : (
          <span className="dim small-text">{save.isSuccess ? 'Saved' : 'No unsaved changes'}</span>
        )}
        {save.error && <span className="error">{save.error.message}</span>}
      </div>
    </div>
  )
}

function ExportButtons({ programId, name }: { programId: number; name: string }) {
  const [copied, setCopied] = useState(false)
  const fetchJson = async () => JSON.stringify(await api.get(`/programs/${programId}/export`), null, 2)
  return (
    <>
      <button
        className="ghost"
        onClick={async () => {
          const blob = new Blob([await fetchJson()], { type: 'application/json' })
          const a = document.createElement('a')
          a.href = URL.createObjectURL(blob)
          a.download = `${name.replace(/[^\w.-]+/g, '_')}.ticker.json`
          a.click()
          URL.revokeObjectURL(a.href)
        }}
      >
        Export
      </button>
      <button
        className="ghost"
        onClick={async () => {
          await navigator.clipboard.writeText(await fetchJson())
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? 'Copied' : 'Copy JSON'}
      </button>
    </>
  )
}
