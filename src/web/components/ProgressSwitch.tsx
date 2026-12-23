/**
 * Whether an exercise is meant to improve, or is upkeep that's just done.
 * With `bare`, only the switch shows and `label` is read out instead.
 */
export function ProgressSwitch({ on, onChange, bare = false, label = 'Progress over time' }: {
  /** 'mixed' for a switch over several exercises that differ */
  on: boolean | 'mixed'
  onChange: (on: boolean) => void
  bare?: boolean
  label?: string
}) {
  return (
    <label className="progress-switch">
      <span className="switch">
        <input
          type="checkbox"
          checked={on === true}
          ref={(el) => {
            if (el) el.indeterminate = on === 'mixed'
          }}
          onChange={() => onChange(on !== true)}
          aria-label={bare ? label : undefined}
        />
        <span aria-hidden />
      </span>
      {!bare && label}
    </label>
  )
}
