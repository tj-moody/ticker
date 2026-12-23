import type { Exercise } from '../api'

// Built-ins come with a start and an end photo from free-exercise-db.

/** Small square of the start position; nothing for exercises without photos. */
export function ExerciseThumb({ exercise, onClick }: { exercise: Exercise; onClick?: () => void }) {
  const src = exercise.images[0]
  if (!src) return null
  return <img className="ex-thumb" src={src} alt="" loading="lazy" onClick={onClick} title={onClick && 'How to'} />
}

/** Start / end photos side by side, plus the written steps. */
export function ExerciseHowTo({ exercise, steps = true }: { exercise: Exercise; steps?: boolean }) {
  const imgs = exercise.images.slice(0, 2)
  if (!imgs.length && !(steps && exercise.instructions.length)) return null
  return (
    <div className="stack" style={{ gap: 8 }}>
      {imgs.length > 0 && (
        <div className="ex-images">
          {imgs.map((src, i) => (
            <figure key={src} style={{ margin: 0 }}>
              <img src={src} alt={`${exercise.name}, ${i === 0 ? 'start' : 'end'} position`} loading="lazy" />
              {imgs.length > 1 && <figcaption>{i === 0 ? 'Start' : 'End'}</figcaption>}
            </figure>
          ))}
        </div>
      )}
      {steps && exercise.instructions.length > 0 && (
        <ol className="dim small-text" style={{ margin: 0, paddingLeft: '1.25rem' }}>
          {exercise.instructions.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
      )}
    </div>
  )
}
