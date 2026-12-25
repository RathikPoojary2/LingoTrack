import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  Activity, BarChart3, BookA, BookOpen, FileQuestion, Globe, GraduationCap, Layers, LayoutDashboard, LogOut, Mail, Menu, Settings, Users, X,
} from 'lucide-react'
import { useAuth } from '../../auth/auth'
import { isNativePlatform } from '../../config'
import { registerBackOverlay } from '../../platform/nativeLifecycle'
import { Mascot } from '../../ui/Mascot'

interface Item { to: string; label: string; icon: typeof Users; end?: boolean }

const TOP: Item[] = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/users', label: 'Users', icon: Users },
  { to: '/admin/languages', label: 'Languages', icon: Globe },
  { to: '/admin/courses', label: 'Courses', icon: GraduationCap },
]
const CONTENT: Item[] = [
  { to: '/admin/content/units', label: 'Units', icon: Layers },
  { to: '/admin/questions', label: 'Questions', icon: FileQuestion },
  { to: '/admin/vocabulary', label: 'Vocabulary', icon: BookA },
]
const BOTTOM: Item[] = [
  { to: '/admin/email', label: 'Email', icon: Mail },
  { to: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/admin/activity', label: 'Platform Activity', icon: Activity },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
]

function Link({ item, onClick, nested = false }: { item: Item; onClick: () => void; nested?: boolean }) {
  const Icon = item.icon
  return (
    <NavLink to={item.to} end={item.end} onClick={onClick} className={({ isActive }) => `ap-link ${nested ? 'is-nested' : ''} ${isActive ? 'is-active' : ''}`}>
      <Icon size={18} aria-hidden /> {item.label}
    </NavLink>
  )
}

/**
 * The separate Admin Portal shell: its own navy sidebar, header and routes. It is only reachable through the existing RequireAdmin guard
 * (and every admin API call is authorised again by the server). Learner pages never render this layout.
 */
export default function AdminLayout() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    const unregisterOverlay = registerBackOverlay(close)
    return () => {
      window.removeEventListener('keydown', onKey)
      unregisterOverlay()
    }
  }, [open])
  return (
    <div className="ap">
      <a className="skip-link" href="#admin-main">Skip to content</a>
      <header className="ap-topbar">
        <button type="button" className="icon-btn ap-burger" aria-expanded={open} aria-controls="ap-side" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen((o) => !o)}>
          {open ? <X size={22} aria-hidden /> : <Menu size={22} aria-hidden />}
        </button>
        <span className="ap-top-brand">LingoTrack Admin Portal</span>
        <span className="ap-who">{user?.name}</span>
      </header>
      {open && <div className="ap-backdrop" aria-hidden onClick={close} />}
      <aside id="ap-side" className={`ap-side ${open ? 'is-open' : ''}`} aria-label="Admin portal">
        <div className="ap-brand">
          <Mascot size={46} float />
          <div>
            <strong>LingoTrack</strong>
            <span>Admin Portal</span>
          </div>
        </div>
        <nav aria-label="Admin">
          {TOP.map((i) => <Link key={i.to} item={i} onClick={close} />)}
          <p className="ap-group"><BookOpen size={16} aria-hidden /> Content</p>
          {CONTENT.map((i) => <Link key={i.to} item={i} onClick={close} nested />)}
          {BOTTOM.map((i) => <Link key={i.to} item={i} onClick={close} />)}
        </nav>
        <div className="ap-side-foot">
          <button type="button" className="ap-link" onClick={() => void signOut().then(() => navigate(isNativePlatform() ? '/login' : '/', { replace: true }))}><LogOut size={18} aria-hidden /> Sign out</button>
        </div>
      </aside>
      <main id="admin-main" className="ap-main" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  )
}
