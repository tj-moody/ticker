import { Logo } from './components/Logo'
import { applyTheme } from './theme'
import { useState } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import Calendar from './pages/Calendar'
import Exercises from './pages/Exercises'
import Log from './pages/Log'
import ProgramDetail from './pages/ProgramDetail'
import Programs from './pages/Programs'
import Progress from './pages/Progress'
import Settings from './pages/Settings'
import LogView from './pages/LogView'
import WorkoutDetail from './pages/WorkoutDetail'

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
)

const tabs = [
  ['/log', 'Today', icon('M3 10v4M6.5 7v10M17.5 7v10M21 10v4M6.5 12h11')], // a barbell
  ['/calendar', 'Calendar', icon('M4 6h16v14H4zM4 10.5h16M8.5 3.5V7M15.5 3.5V7')],
  ['/programs', 'Programs', icon('M4 6h16M4 12h16M4 18h10')],
  ['/exercises', 'Exercises', icon('M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM20 20l-4.8-4.8')],
  ['/progress', 'Progress', icon('M6 9v11M4 12h4v5H4zM12 6v11M10 8.5h4v5h-4zM18 3v11M16 5h4v6h-4z')], // candles
] as const

export default function App() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const active = (to: string) => pathname.startsWith(to) || (to === '/programs' && pathname.startsWith('/workouts/'))
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const focused = pathname.startsWith('/logs/') // a workout gets the whole screen
  return (
    <>
      {!focused && (
        <header>
          <button className="wordmark" onClick={() => navigate('/log')} aria-label="ticker, go to today"><Logo />ticker</button>
          <nav className="tabs" aria-label="Main">
            {tabs.map(([to, label, svg]) => (
              <button key={to} className={active(to) ? 'active' : ''} aria-current={active(to) ? 'page' : undefined} onClick={() => navigate(to)}>
                {svg}
                <span>{label}</span>
              </button>
            ))}
          </nav>
          <div className="header-tools">
            <button className={`icon-btn${pathname === '/settings' ? ' active' : ''}`} aria-label="Settings" title="Settings" onClick={() => navigate('/settings')}>
              {icon('M4 7h9M19 7h1M4 17h1M11 17h9M16 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM8 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z')}
            </button>
            <button
              className="icon-btn"
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={dark ? 'Light mode' : 'Dark mode'}
              onClick={() => {
                const next = !dark
                setDark(next)
                applyTheme(next)
                localStorage.setItem('theme', next ? 'dark' : 'light')
              }}
            >
              {dark
                ? icon('M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4')
                : icon('M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z')}
            </button>
          </div>
        </header>
      )}
      <main>
        <Routes>
          <Route path="/" element={<Navigate to="/log" replace />} />
          <Route path="/log" element={<Log />} />
          <Route path="/logs/:id" element={<LogView />} />
          <Route path="/workouts/:id" element={<WorkoutDetail />} />
          <Route path="/calendar" element={<Calendar />} />
          <Route path="/programs" element={<Programs />} />
          <Route path="/programs/:id" element={<ProgramDetail />} />
          <Route path="/exercises" element={<Exercises />} />
          <Route path="/progress" element={<Progress />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<p className="dim">Not found.</p>} />
        </Routes>
      </main>
    </>
  )
}
