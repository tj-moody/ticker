/**
 * Round ▶ with a label: the main "go" action ("Start", "Log").
 * With `choices`, the line under the label is the workout's name as a quiet
 * dropdown, so you can pick another one before starting.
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
    <div className="play-btn">
      <button className="play" onClick={onStart} disabled={disabled} aria-label={`${verb} ${name}`}>
        {/* drawn, not a ▶ character: fonts place that glyph unpredictably. Nudged right
            of center because a triangle's visual weight sits left of its box center. */}
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden>
          <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" fill="currentColor" />
        </svg>
      </button>
      <div className="play-text">
        <button className="play-verb" onClick={onStart} disabled={disabled}>
          {choices ? verb : `${verb} ${name}`}
        </button>
        {choices && (
          <label className="play-choice">
            <span>{name}</span>
            <span aria-hidden>▾</span>
            <select value={value} onChange={(e) => onChoose?.(e.target.value)} aria-label="Which workout">
              {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
        )}
      </div>
    </div>
  )
}

/**
 * Quiet "+ Log workout ▾": picking a workout from the menu starts it.
 * For past days, extra workouts and rest days, where a big ▶ would be too loud.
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
    <label className={`add-chip add-menu${disabled ? ' disabled' : ''}`}>
      + {label} <span aria-hidden>▾</span>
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
