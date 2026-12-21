/** The ticker mark: candles (up, down, up) running into a dumbbell. Same drawing as public/icon.svg, without the tile. */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg className="logo" viewBox="4 4 56 56" width={size} height={size} aria-hidden>
      <rect x="10" y="37" width="2" height="21" style={{ fill: "var(--logo-up)" }}/>
      <rect x="6.5" y="41" width="9" height="13" rx="1" style={{ fill: "var(--logo-up)" }}/>
      <rect x="21" y="38" width="2" height="13" style={{ fill: "var(--logo-down)" }}/>
      <rect x="17.5" y="41" width="9" height="6" rx="1" style={{ fill: "var(--logo-down)" }}/>
      <rect x="32" y="18" width="2" height="32" style={{ fill: "var(--logo-up)" }}/>
      <rect x="28.5" y="23" width="9" height="23" rx="1" style={{ fill: "var(--logo-up)" }}/>
      <path d="M43.5 6 h13 l2.5 4 v2 l-2.5 4 h-13 l-2.5 -4 v-2z" fill="currentColor"/>
      <rect x="48.5" y="16" width="3" height="12" fill="currentColor"/>
      <path d="M43.5 28 h13 l2.5 4 v2 l-2.5 4 h-13 l-2.5 -4 v-2z" fill="currentColor"/>
    </svg>
  )
}
