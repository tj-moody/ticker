/**
 * The main "go" button ("Start Upper A"). With `choices`, a quiet dropdown
 * beside it lets you pick another workout before starting.
 */
export function PlayButton({
  verb,
  name,
  onStart,
  disabled,
  choices,
  value,
  onChoose,
}: {
  verb: string
  name: string
  onStart: () => void
  disabled?: boolean
  choices?: { value: string; label: string }[]
  value?: string
  onChoose?: (value: string) => void
}) {
  return (
    <div className="row">
      <button className="go" onClick={onStart} disabled={disabled}>{verb} {name}</button>
      {choices && (
        <label className="add-menu">
          Change <span className="caret" aria-hidden />
          <select value={value} onChange={(e) => onChoose?.(e.target.value)} aria-label="Which workout">
            {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
      )}
    </div>
  )
}

/**
 * Quiet "Log a workout" menu: picking a workout from the menu starts it.
 * For past days, extra workouts and rest days, where a big button would be too loud.
 */
export function AddWorkoutMenu({
  label,
  choices,
  onPick,
  disabled,
}: {
  label: string
  choices: { value: string; label: string }[]
  onPick: (value: string) => void
  disabled?: boolean
}) {
  return (
    <label className={`add-menu${disabled ? ' disabled' : ''}`}>
      {label} <span className="caret" aria-hidden />
      <select
        value="pick"
        disabled={disabled}
        onChange={(e) => e.target.value !== 'pick' && onPick(e.target.value)}
        aria-label={label}
      >
        <option value="pick" disabled>
          Choose a workout…
        </option>
        {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
      </select>
    </label>
  )
}
