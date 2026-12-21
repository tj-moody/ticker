import { Logo } from './components/Logo'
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

const tabs = [
  ['/log', 'Log'],
  ['/calendar', 'Calendar'],
  ['/programs', 'Programs'],
  ['/exercises', 'Exercises'],
  ['/progress', 'Progress'],
] as const

export default function App() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const active = (to: string) =>
    pathname.startsWith(to) || (to === '/log' && pathname.startsWith('/logs/')) || (to === '/programs' && pathname.startsWith('/workouts/'))
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  return (
    <>
      <header>
        <h1 className="wordmark"><Logo />ticker</h1>
        <span style={{ marginLeft: 'auto' }} />
        <button className={`ghost${pathname === '/settings' ? ' active' : ''}`} onClick={() => navigate('/settings')}>
          Settings
        </button>
        <button
          className="ghost theme-toggle"
          aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
          title={dark ? 'Light mode' : 'Dark mode'}
          onClick={() => {
            const next = !dark
            setDark(next)
            document.documentElement.classList.toggle('dark', next)
            localStorage.setItem('theme', next ? 'dark' : 'light')
          }}
        >
          {dark ? (
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
            </svg>
          )}
        </button>
      </header>
      <nav className="tabs">
        {tabs.map(([to, label]) => (
          <button key={to} className={`ghost${active(to) ? ' active' : ''}`} onClick={() => navigate(to)}>
            {label}
          </button>
        ))}
      </nav>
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
    </>
  )
}
