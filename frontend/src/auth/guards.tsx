import type { ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { isNativePlatform } from '../config'
import { useI18n } from '../i18n/i18n'
import { hasCompletedColdSplash } from '../platform/StartupSplash'
import { Mascot } from '../ui/Mascot'
import { ErrorState } from '../ui/primitives'
import { useAuth } from './auth'

export function Splash() {
  const { t } = useI18n()
  return (
    <div className="splash" role="status" aria-live="polite">
      <Mascot mood="idle" size={120} float />
      <p>{t('splash.loading')}</p>
    </div>
  )
}

/** Any signed-in learner. Sends visitors to /login and remembers where they were going. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { state, refresh } = useAuth()
  const location = useLocation()
  if (state.status === 'loading') {
    if (isNativePlatform() && !hasCompletedColdSplash()) return null
    return <Splash />
  }
  if (state.status === 'error') return <div className="container"><ErrorState error={state.error} onRetry={() => void refresh()} /></div>
  if (state.status === 'anonymous') return <Navigate to="/login" replace state={{ from: location.pathname, expired: state.expired }} />
  return <>{children}</>
}

/** Where a signed-in person lands: administrators have their own portal, learners have the learner app. */
export function homePath(user: { role: string } | null): string {
  return user?.role === 'admin' ? '/admin' : '/app'
}

/** Learner screens are for learners. An administrator is sent to the admin portal and never sees learner content. */
export function RequireLearner({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth()
  if (isAdmin) return <Navigate to="/admin" replace />
  return <>{children}</>
}

/** Learner screens need finished onboarding (the backend answers 403 otherwise). Administrators are redirected away first. */
export function RequireOnboarded({ children }: { children: ReactNode }) {
  const { user, isAdmin } = useAuth()
  if (isAdmin) return <Navigate to="/admin" replace />
  if (user && !user.onboarding_completed) return <Navigate to="/onboarding" replace />
  return <>{children}</>
}

/**
 * Hides admin screens from non-admins. This is only a convenience: every /admin/* request is authorised by the server,
 * which answers 403 to anyone who is not an admin regardless of what this component shows.
 */
export function RequireAdmin({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth()
  const { t } = useI18n()
  if (!isAdmin) {
    return (
      <div className="container">
        <div className="state panel" role="alert">
          <Mascot mood="incorrect" size={110} />
          <h2>{t('admin.only')}</h2>
          <p>{t('admin.only.text')}</p>
          <Link className="btn btn-soft" to="/app">{t('admin.backToLearning')}</Link>
        </div>
      </div>
    )
  }
  return <>{children}</>
}
