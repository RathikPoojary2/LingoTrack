import { useEffect, useState } from 'react'
import { NavLink, useLocation, useNavigate, useOutlet } from 'react-router-dom'
import { motion } from 'motion/react'
import { BookOpen, Globe, LayoutDashboard, LogOut, Map as MapIcon, Mic, MoreHorizontal, RefreshCcw, Settings, Swords, X } from 'lucide-react'
import { useAuth } from '../../auth/auth'
import { isNativePlatform } from '../../config'
import { useI18n } from '../../i18n/i18n'
import { registerBackOverlay } from '../../platform/nativeLifecycle'
import { Logo } from '../../ui/Logo'
import { SoundToggle } from '../../ui/SoundToggle'
import { useReducedMotion } from '../../ui/primitives'
import { Hud } from './Hud'
import { beginAchievementWatch } from './achievementWatch'

export default function AppLayout() {
  const { t } = useI18n()
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const outlet = useOutlet()
  const reduce = useReducedMotion()
  const native = isNativePlatform()
  const [moreOpen, setMoreOpen] = useState(false)
  const userId = user?.id
  useEffect(() => { if (userId) void beginAchievementWatch(userId) }, [userId])

  type NavItem = { to: string; end?: boolean; icon: typeof LayoutDashboard; label: string }
  const primaryItems: NavItem[] = [
    { to: '/app', end: true, icon: LayoutDashboard, label: t('nav.dashboard') },
    { to: '/app/learn', icon: MapIcon, label: t('nav.learn') },
    { to: '/app/practice', icon: Swords, label: t('nav.practice') },
    { to: '/app/speaking', icon: Mic, label: t('nav.speaking') },
  ]
  const secondaryItems: NavItem[] = [
    { to: '/app/revision', icon: RefreshCcw, label: t('nav.revision') },
    { to: '/app/vocabulary', icon: BookOpen, label: t('nav.vocabulary') },
    { to: '/app/languages', icon: Globe, label: t('nav.languages') },
    { to: '/app/settings', icon: Settings, label: t('nav.settings') },
  ]
  const items: NavItem[] = [
    primaryItems[0],
    primaryItems[1],
    primaryItems[2],
    secondaryItems[0],
    secondaryItems[1],
    primaryItems[3],
    secondaryItems[2],
    secondaryItems[3],
  ]

  const moreRouteActive = secondaryItems.some((item) => location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)) || location.pathname === '/app/achievements'

  useEffect(() => {
    setMoreOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!moreOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false)
    }
    window.addEventListener('keydown', onKey)
    const unregisterOverlay = registerBackOverlay(() => setMoreOpen(false))
    return () => {
      window.removeEventListener('keydown', onKey)
      unregisterOverlay()
    }
  }, [moreOpen])

  return (
    <div className="shell">
      <a className="skip-link" href="#main">{t('common.skipToContent')}</a>
      <aside className="sidebar">
        <Logo />
        <nav aria-label={t('common.mainNav')}>
          <ul>
            {items.map(({ to, end, icon: Icon, label }) => (
              <li key={to}>
                <NavLink to={to} end={end} className={({ isActive }) => `side-link ${isActive ? 'is-active' : ''}`}>
                  <Icon size={22} aria-hidden /> <span>{label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="side-foot">
          <div className="row between">
            <span className="small muted ellipsis">{user?.name}</span>
            <SoundToggle />
          </div>
          <button type="button" className="side-link" onClick={() => void signOut().then(() => navigate(native ? '/login' : '/', { replace: true }))}>
            <LogOut size={22} aria-hidden /> <span>{t('nav.logout')}</span>
          </button>
        </div>
      </aside>

      <header className="topbar">
        <Logo compact to={native ? '/app' : '/'} />
        <Hud />
        <SoundToggle />
      </header>

      <main id="main" className="main" tabIndex={-1} data-lumo-scope>
        <div className="hud-desktop" data-lumo-ignore><Hud /></div>
        <motion.div
          key={location.pathname}
          className="container page"
          initial={reduce ? false : native ? { opacity: 0 } : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={native ? { duration: 0.16, ease: 'easeOut' } : { duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        >
          {outlet}
        </motion.div>
      </main>

      {moreOpen && <div className="tab-backdrop" aria-hidden onClick={() => setMoreOpen(false)} />}

      <nav className="tabbar" aria-label={t('common.mainNav')}>
        {moreOpen && (
          <div id="mobile-more-nav" className="tab-more-sheet" role="group" aria-label={t('nav.more')}>
            <div className="tab-more-head">
              <span>{t('nav.more')}</span>
              <button type="button" className="tab-more-close" aria-label={t('common.close')} onClick={() => setMoreOpen(false)}>
                <X size={18} aria-hidden />
              </button>
            </div>
            <div className="tab-more-grid">
              {secondaryItems.map(({ to, icon: Icon, label }) => (
                <NavLink
                  key={to}
                  to={to}
                  onClick={() => setMoreOpen(false)}
                  className={({ isActive }) => `tab-more-link ${isActive ? 'is-active' : ''}`}
                >
                  <Icon size={20} aria-hidden />
                  <span>{label}</span>
                </NavLink>
              ))}
            </div>
          </div>
        )}
        <div className="tabbar-row">
          {primaryItems.map(({ to, end, icon: Icon, label }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `tab-link ${isActive ? 'is-active' : ''}`}>
              <Icon size={20} aria-hidden /> <span>{label}</span>
            </NavLink>
          ))}
          <button
            type="button"
            className={`tab-link tab-more-btn ${moreOpen || moreRouteActive ? 'is-active' : ''}`}
            aria-expanded={moreOpen}
            aria-controls="mobile-more-nav"
            onClick={() => setMoreOpen((v) => !v)}
          >
            <MoreHorizontal size={20} aria-hidden /> <span>{t('nav.more')}</span>
          </button>
        </div>
      </nav>
    </div>
  )
}
