import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { BackButton } from '../components/BackButton'
import { api, today, type LoggedSet, type LogFull } from '../api'
import { ExercisePicker } from '../components/ExercisePicker'
import { ExerciseHowTo, ExerciseThumb } from '../components/ExerciseImages'
import { shortDate } from '../components/LogList'
import { fmtDuration, startRest, stopRest, useNow } from '../components/RestTimer'
import { Sheet } from '../components/Sheet'
import { Stage } from '../components/Stage'
import { Check } from '../components/Check'
import { useDay } from '../day'
import { Juice, type Hit } from '../components/Juice'
import { ProgressSwitch } from '../components/ProgressSwitch'
import { Quote } from '../components/Quote'
import { amount, changes, quoteOf, setText, shownTrend, trendOf, type LogEntry } from '../session'
import { playFinish, playSet, unlockSound } from '../sound'
import { useStartLog } from '../startLog'
import { toDisplay, usePrefs, useUnits } from '../units'
import { ExerciseForm } from './Exercises'

const LONGEST = 6 * 3600 // past this a log was left open, and its clock means nothing

/** Each log gets a fresh page, so going straight to the next workout carries nothing over. */
export default function LogView() {
  const id = Number(useParams().id)
  return <LogPage key={id} id={id} />
}

function LogPage({ id }: { id: number }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const key = ['log', id]
  const { data: w, error } = useQuery({ queryKey: key, queryFn: () => api.get<LogFull>(`/logs/${id}`) })
  const refetch = () => qc.invalidateQueries({ queryKey: key })
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())
  const [picked, setPicked] = useState<number | null>(null) // a set opened from the list
  const [lastEntry, setLastEntry] = useState<number | null>(null) // exercise of the last finished set
  const [details, setDetails] = useState<number | null>(null)
  const [hit, setHit] = useState<Hit | null>(null)
  const { data: prefs } = usePrefs()
  const showWeaker = prefs?.showWeaker ?? false
  const units = useUnits()
  const top = useRef<HTMLDivElement>(null)

  const send = (setId: number) => {
    clearTimeout(timers.current.get(setId))
    timers.current.delete(setId)
    const s = qc.getQueryData<LogFull>(key)?.exercises.flatMap((e) => e.sets).find((x) => x.id === setId)
    return s ? api.patch(`/logs/sets/${setId}`, s).catch(refetch) : undefined
  }
  const flush = () => Promise.all([...timers.current.keys()].map(send))

  // Optimistic local update; typing is debounced, completing a set saves now.
  const patchSet = (setId: number, patch: Partial<LoggedSet>, immediate = false) => {
    qc.setQueryData<LogFull>(key, (old) =>
      old && {
        ...old,
        exercises: old.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => (s.id === setId ? { ...s, ...patch } : s)) })),
      },
    )
    clearTimeout(timers.current.get(setId))
    if (immediate) send(setId)
    else timers.current.set(setId, setTimeout(() => send(setId), 400))
  }

  // flush pending edits when leaving the page
  useEffect(() => {
    const onHide = () => void flush()
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      onHide()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  // save pending edits before anything that reloads the log, or the reload shows old numbers
  const after = <A,>(fn: (a: A) => Promise<unknown>) => async (a: A) => {
    await flush()
    return fn(a)
  }
  const addSet = useMutation({ mutationFn: after((entryId: number) => api.post(`/logs/exercises/${entryId}/sets`)), onSuccess: refetch })
  const delSet = useMutation({
    mutationFn: (setId: number) => {
      clearTimeout(timers.current.get(setId))
      timers.current.delete(setId)
      return flush().then(() => api.del(`/logs/sets/${setId}`))
    },
    onSuccess: refetch,
  })
  const addExercise = useMutation({ mutationFn: after((exerciseId: number) => api.post(`/logs/${id}/exercises`, { exerciseId })), onSuccess: refetch })
  const delExercise = useMutation({ mutationFn: after((entryId: number) => api.del(`/logs/exercises/${entryId}`)), onSuccess: refetch })
  const setProgress = useMutation({
    mutationFn: after((p: { entryId: number; progress: boolean }) => api.patch(`/logs/exercises/${p.entryId}`, { progress: p.progress })),
    onSuccess: refetch,
  })
  const refreshLists = () => {
    qc.invalidateQueries({ queryKey: ['logs'] })
    qc.invalidateQueries({ queryKey: ['calendar'] })
  }
  const finish = useMutation({
    mutationFn: after((finished: boolean) => {
      if (finished) stopRest()
      return api.patch(`/logs/${id}`, { finished })
    }),
    onSuccess: (_: unknown, finished: boolean) => {
      setPicked(null)
      if (finished) {
        playFinish()
        setHit({ id: Date.now(), size: 'finish' })
      }
      refetch()
      refreshLists()
      window.scrollTo({ top: 0 })
    },
  })
  const remove = useMutation({
    mutationFn: () => api.del(`/logs/${id}`),
    onSuccess: () => {
      stopRest()
      refreshLists()
      navigate('/log')
    },
  })

  if (error) return <p className="error">{error.message}</p>
  if (!w) return <p className="dim">Loading…</p>

  if (w.name) return <Navigate to="/calendar" replace /> // an activity: nothing to fill in here

  const finished = w.finishedAt != null
  const all = w.exercises.flatMap((entry) => entry.sets.map((set) => ({ entry, set })))
  const todo = all.filter((x) => !x.set.completed)
  // the set you opened, else the next one: same exercise first, then in order
  const current =
    all.find((x) => x.set.id === picked) ?? (finished ? undefined : (todo.find((x) => x.entry.id === lastEntry) ?? todo[0]))
  const quote = quoteOf(w.exercises, units.weight, units.distance, showWeaker)
  const shown = w.exercises.find((e) => e.id === details)
  const err = [addSet, delSet, addExercise, delExercise, setProgress, finish, remove].find((m) => m.error)?.error

  const open = (setId: number) => {
    setPicked(setId)
    top.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  const change = (entry: LogEntry, set: LoggedSet, patch: Partial<LoggedSet>) => {
    patchSet(set.id, patch)
    // a new working weight carries to the sets after it that had the same one
    if ('weight' in patch && !set.completed && !finished) {
      const from = entry.sets.findIndex((s) => s.id === set.id)
      for (const s of entry.sets.slice(from + 1)) if (!s.completed && s.weight === set.weight) patchSet(s.id, { weight: patch.weight })
    }
  }

  const complete = (entry: LogEntry, set: LoggedSet) => {
    patchSet(set.id, { completed: true, completedAt: finished ? null : new Date().toISOString() }, true)
    setLastEntry(entry.id)
    setPicked(null)
    const prev = entry.previous?.sets[entry.sets.findIndex((s) => s.id === set.id)]
    const better = entry.progress && trendOf(set, prev) === 'up'
    playSet((all.length - todo.length + 1) / all.length, better)
    navigator.vibrate?.(better ? [30, 40, 60] : 30)
    setHit({
      id: Date.now(),
      size: better ? 'better' : 'set',
      text: better && prev ? changes(set, prev, entry.exercise, units.weight, units.distance(entry.exercise)).filter((c) => c.startsWith('+')).join(', ') : undefined,
    })
    // no rest after the workout's final set, when filling in a finished log, or with the timer off
    if (!finished && prefs?.restSec !== 0 && todo.some((x) => x.set.id !== set.id)) startRest()
    else stopRest()
  }

  return (
    <section className={`workout${finished ? ' finished' : ''}`}>
      <div className="workout-bar">
        <BackButton fallback="/log" />
        {!finished && w.startedAt && <Clock since={new Date(w.startedAt).getTime()} />}
        {finished ? (
          <button className="ghost" onClick={() => finish.mutate(false)}>Reopen</button>
        ) : (
          <button className="chip" onClick={() => { unlockSound(); finish.mutate(true) }} disabled={finish.isPending}>Finish</button>
        )}
      </div>

      <div className="workout-main" ref={top}>
        <div className="workout-title">
          <h1>{w.workoutName ?? 'Freestyle'}</h1>
          {finished && <span className="dim">{shortDate(w.date)}</span>}
        </div>
        <Quote
          sets={quote}
          currentId={finished ? null : current?.set.id}
          startedAt={w.startedAt ? new Date(w.startedAt).getTime() : null}
          restSec={prefs?.restSec ?? 90}
          finished={finished}
        />
        {finished && <Recap log={w} />}
        {finished && w.date === today() && <DayDone />}

        <Juice hit={hit}>
          {current ? (
            <Stage
              key={current.set.id}
              entry={current.entry}
              set={current.set}
              onChange={(p) => change(current.entry, current.set, p)}
              onDone={() => complete(current.entry, current.set)}
              onUndo={() => patchSet(current.set.id, { completed: false, completedAt: null }, true)}
              onRemove={() => {
                setPicked(null)
                delSet.mutate(current.set.id)
              }}
              onDetails={() => setDetails(current.entry.id)}
              onClose={() => setPicked(null)}
              showWeaker={showWeaker}
            />
          ) : finished ? null : all.length > 0 ? (
            <div className="stage stage-message">
              <h2>That's every set</h2>
              <p>Finish now, or add another set or exercise first.</p>
              <div className="stage-actions">
                <button className="stage-main" onClick={() => { unlockSound(); finish.mutate(true) }} disabled={finish.isPending}>Finish workout</button>
              </div>
            </div>
          ) : (
            <div className="stage stage-message">
              <h2>What's first?</h2>
              <p>Search for an exercise below. Your last weights fill in for you.</p>
            </div>
          )}
        </Juice>
        {err && <p className="error">{err.message}</p>}
      </div>

      <div className="workout-list">
        {!finished && w.workoutNotes?.trim() && <p className="prose">{w.workoutNotes.trim()}</p>}
        {w.exercises.map((e, i) => (
          <ExerciseSets
            key={e.id}
            entry={e}
            number={i + 1}
            currentId={current?.set.id}
            onOpen={open}
            onAdd={() => addSet.mutate(e.id)}
            adding={addSet.isPending}
            onDetails={() => setDetails(e.id)}
          />
        ))}
        <ExercisePicker onPick={(e) => addExercise.mutate(e.id)} />
        <button className="ghost danger workout-delete" onClick={() => confirm('Delete this log? Its sets are lost.') && remove.mutate()}>
          Delete log
        </button>
      </div>

      {shown && (
        <Details
          entry={shown}
          onClose={() => setDetails(null)}
          onProgress={(progress) => setProgress.mutate({ entryId: shown.id, progress })}
          onRemove={() => {
            setDetails(null)
            delExercise.mutate(shown.id)
          }}
        />
      )}
    </section>
  )
}

function Clock({ since }: { since: number }) {
  const sec = (useNow(1000) - since) / 1000
  return sec < LONGEST ? <span className="workout-clock" role="timer" aria-label="Time since you started">{fmtDuration(sec)}</span> : null
}

/** One exercise in the list: its sets as buttons that open on the stage. */
function ExerciseSets({
  entry,
  number,
  currentId,
  onOpen,
  onAdd,
  adding,
  onDetails,
}: {
  entry: LogEntry
  /** matches its block on the chart */
  number: number
  currentId?: number
  onOpen: (setId: number) => void
  onAdd: () => void
  adding: boolean
  onDetails: () => void
}) {
  const units = useUnits()
  const showWeaker = usePrefs().data?.showWeaker ?? false
  const dist = units.distance(entry.exercise)
  const name = entry.exercise.name
  const now = entry.sets.some((s) => s.id === currentId)
  return (
    <div className={`ex-sets${now ? ' now' : ''}`}>
      <div className="ex-sets-head">
        {entry.exercise.images.length > 0 && (
          <button className="ex-photo" onClick={onDetails} aria-label={`How to do ${name}`}>
            <ExerciseThumb exercise={entry.exercise} />
          </button>
        )}
        <h3><span className="ex-number">{number}</span>{name}</h3>
        <button className="icon-btn" onClick={onDetails} aria-label={`${name}: how to, edit, remove`}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden>
            <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
          </svg>
        </button>
      </div>
      <div className="pills">
        {entry.sets.map((s, i) => (
          <button
            key={s.id}
            className={['pill', s.completed && `done ${shownTrend(entry, i, showWeaker)}`, s.id === currentId && 'current'].filter(Boolean).join(' ')}
            aria-label={`Set ${i + 1}, ${setText(s, units.weight, dist)}, ${s.completed ? 'done' : 'to do'}`}
            aria-current={s.id === currentId || undefined}
            onClick={() => onOpen(s.id)}
          >
            {amount(s, dist) || '–'}
            {s.weight ? <small>{toDisplay(s.weight, units.weight)} {units.weight.label}</small> : null}
          </button>
        ))}
        <button className="pill add" onClick={onAdd} disabled={adding} aria-label={`Add a set of ${name}`}>+</button>
      </div>
    </div>
  )
}

/** How long the finished session took. */
function Recap({ log }: { log: LogFull }) {
  const sec = log.startedAt && log.finishedAt ? (new Date(log.finishedAt).getTime() - new Date(log.startedAt).getTime()) / 1000 : null
  if (sec == null || sec >= LONGEST) return null
  return <p className="recap">Finished in <strong>{fmtDuration(sec)}</strong></p>
}

/** After a finished workout: what's still on today's schedule, or that the day is done. */
function DayDone() {
  const { date, cal, allDone, todo, next } = useDay()
  const start = useStartLog(date)
  if (todo.length) {
    const names = todo.map((e) => cal!.workouts[e.workoutId!] ?? 'Workout')
    return (
      <div className="day-done-note" role="status">
        <div>
          <h2>Next: {names[0]}</h2>
          {names.length > 1 && <p>Then {names.slice(1).join(', ')}.</p>}
          {start.error && <p className="error">{start.error.message}</p>}
        </div>
        <button className="chip primary" onClick={() => start.mutate({ workoutId: todo[0].workoutId, programId: todo[0].programId })} disabled={start.isPending}>Start</button>
      </div>
    )
  }
  if (!allDone) return null
  return (
    <div className="day-done-note" role="status">
      <Check />
      <div>
        <h2>Done for today</h2>
        <p>That's everything on your schedule. {next}</p>
      </div>
    </div>
  )
}

function Details({ entry, onClose, onProgress, onRemove }: { entry: LogEntry; onClose: () => void; onProgress: (on: boolean) => void; onRemove: () => void }) {
  const ex = entry.exercise
  const isAdmin = usePrefs().data?.isAdmin ?? false
  const [editing, setEditing] = useState(false)
  return (
    <Sheet title={ex.name} onClose={onClose}>
      {entry.notes && <p>{entry.notes}</p>}
      <div>
        <ProgressSwitch on={entry.progress} onChange={onProgress} />
        <p className="dim small-text">Compares each set with last time. This changes today only; edit the workout's plan to change it every time.</p>
      </div>
      {editing ? <ExerciseForm key={ex.id} exercise={ex} onDone={() => setEditing(false)} /> : <ExerciseHowTo exercise={ex} />}
      <div className="row">
        {!editing && (ex.userId != null || isAdmin) && <button className="chip" onClick={() => setEditing(true)}>Edit exercise</button>}
        <button className="ghost danger" onClick={() => confirm(`Remove ${ex.name} from this workout?`) && onRemove()}>Remove from workout</button>
      </div>
    </Sheet>
  )
}
