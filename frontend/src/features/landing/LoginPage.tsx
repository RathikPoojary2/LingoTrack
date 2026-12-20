import { Link, Navigate, useLocation } from 'react-router-dom'
import { BookOpen, LineChart, Mic, ShieldCheck } from 'lucide-react'
import { motion } from 'motion/react'
import { Mascot } from '../../ui/Mascot'
import { useAuth } from '../../auth/auth'
import { GoogleSignIn } from '../../auth/GoogleSignIn'
import { homePath, Splash } from '../../auth/guards'
import { useI18n } from '../../i18n/i18n'
import { Logo } from '../../ui/Logo'
import { ErrorState, useReducedMotion } from '../../ui/primitives'

export default function LoginPage() {
  const { t } = useI18n()
  const reduce = useReducedMotion()
  const { state, user, isAdmin, refresh } = useAuth()
  const location = useLocation()
  const from = (location.state as { from?: string; expired?: boolean } | null)?.from
  const expired = (location.state as { expired?: boolean } | null)?.expired

  if (state.status === 'loading') return <Splash />
  if (state.status === 'error') return <div className="container"><ErrorState error={state.error} onRetry={() => void refresh()} /></div>
  // An administrator always lands in the admin portal; a learner returns to where they were going (never into /admin).
  if (state.status === 'authenticated') {
    const back = from && from.startsWith('/') && !from.startsWith('/admin') ? from : homePath(user)
    return <Navigate to={isAdmin ? '/admin' : back} replace />
  }

  const perks = [
    { icon: BookOpen, text: t('login.perk.learn') },
    { icon: Mic, text: t('login.perk.speak') },
    { icon: LineChart, text: t('login.perk.track') },
  ]
  const hellos = ['Hallo', 'Hola', 'Bonjour', 'Ciao', 'こんにちは', 'नमस्ते']

  return (
    <main className="login">
      <div className="login-shell">
        <motion.aside className="login-brand" initial={reduce ? false : { opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.6, ease: 'easeOut' }}>
          <Logo />
          <h2 className="login-brand-title">{t('login.brand.title')}</h2>
          <p className="login-brand-lead">{t('login.brand.lead')}</p>
          <ul className="login-perks">
            {perks.map(({ icon: Icon, text }) => (
              <li key={text}><span className="login-perk-icon" aria-hidden><Icon size={18} /></span>{text}</li>
            ))}
          </ul>
          <ul className="login-hellos" aria-hidden>
            {hellos.map((h, i) => <li key={h} style={{ animationDelay: `${i * 0.7}s` }}>{h}</li>)}
          </ul>
        </motion.aside>

        <motion.div className="login-card" initial={reduce ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.1, ease: 'easeOut' }}>
          <div className="login-body">
            <Mascot mood="celebrate" size={112} float />
            <h1>{t('login.title')}</h1>
            <p className="lead">{t('login.lead')}</p>
            {expired && <div className="notice notice-warn" role="status">{t('login.expired')}</div>}
            <div className="login-google"><GoogleSignIn /></div>
            <p className="login-secure"><ShieldCheck size={16} aria-hidden /> {t('login.secure')}</p>
            <p className="muted small">{t('login.note')}</p>
            <div className="login-legal">
              <Link to="/privacy-policy">{t('legal.privacy')}</Link>
              <span aria-hidden>·</span>
              <Link to="/terms-of-service">{t('legal.terms')}</Link>
            </div>
            <Link to="/" className="btn btn-ghost btn-sm">{t('login.back')}</Link>
          </div>
        </motion.div>
      </div>
    </main>
  )
}
