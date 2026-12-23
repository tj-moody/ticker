import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, today, type Log, type LogSummary } from '../api'
import { Sheet } from './Sheet'

/**
 * Something you did (or will do) that isn't tracked set by set: pickup
 * basketball, a gym class. Just a name, a day and an optional description.
 */
export function ActivitySheet({ activity, date, onClose }: { activity?: Log; date?: string; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(activity?.name ?? '')
  const [day, setDay] = useState(activity?.date ?? date ?? today())
  const [notes, setNotes] = useState(activity?.notes ?? '')
  const { data: logs = [] } = useQuery({ queryKey: ['logs'], queryFn: () => api.get<LogSummary[]>('/logs') })
  const before = [...new Set(logs.flatMap((l) => (l.name ? [l.name] : [])))]

  const done = () => {
    qc.invalidateQueries({ queryKey: ['logs'] })
    qc.invalidateQueries({ queryKey: ['calendar'] })
    onClose()
  }
  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), date: day, notes: notes.trim() || null }
      return activity ? api.patch(`/logs/${activity.id}`, body) : api.post('/logs', body)
    },
    onSuccess: done,
  })
  const remove = useMutation({ mutationFn: () => api.del(`/logs/${activity!.id}`), onSuccess: done })
  const err = save.error ?? remove.error

  return (
    <Sheet title={activity ? 'Edit activity' : 'Add activity'} onClose={onClose}>
      <form
        className="activity-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim() && day) save.mutate()
        }}
      >
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Pickup basketball" list="activity-names" autoFocus={!activity} required />
          <datalist id="activity-names">{before.map((n) => <option key={n} value={n} />)}</datalist>
        </label>
        <label>
          Day
          <input type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
        </label>
        <label>
          Description (optional)
          <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        {err && <p className="error">{err.message}</p>}
        <div className="row">
          <button className="chip primary" disabled={!name.trim() || !day || save.isPending}>{activity ? 'Save' : 'Add'}</button>
          {activity && (
            <button type="button" className="ghost danger" disabled={remove.isPending} onClick={() => confirm(`Delete ${activity.name}?`) && remove.mutate()}>
              Delete
            </button>
          )}
        </div>
      </form>
    </Sheet>
  )
}

/** Button that opens an empty one for `date`. */
export function AddActivity({ date }: { date: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="chip" onClick={() => setOpen(true)}>Add activity</button>
      {open && <ActivitySheet date={date} onClose={() => setOpen(false)} />}
    </>
  )
}
