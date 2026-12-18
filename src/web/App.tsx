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
        <h1>ticker</h1>
        <span style={{ marginLeft: 'auto' }} />
        <button className={`ghost${pathname === '/settings' ? ' active' : ''}`} onClick={() => navigate('/settings')}>
          Settings
        </button>
        <button
          className="ghost"
          onClick={() => {
            const next = !dark
            setDark(next)
            document.documentElement.classList.toggle('dark', next)
            localStorage.setItem('theme', next ? 'dark' : 'light')
          }}
        >
          {dark ? 'Light' : 'Dark'}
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
