import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Shield, FileText } from 'lucide-react'
import { useAuth } from '../../auth/auth'
import { homePath } from '../../auth/guards'
import { isNativePlatform } from '../../config'
import { useI18n } from '../../i18n/i18n'
import { Logo } from '../../ui/Logo'
import { SoundToggle } from '../../ui/SoundToggle'

export interface LegalSectionLink {
  id: string
  label: string
}

interface LegalLayoutProps {
  pageTitle: string
  badge: string
  headline: string
  lead: string
  effectiveDate: string
  canonicalUrl: string
  currentPath: '/privacy-policy' | '/terms-of-service'
  sections: LegalSectionLink[]
  children: ReactNode
}

export function LegalLayout({
  pageTitle,
  badge,
  headline,
  lead,
  effectiveDate,
  canonicalUrl,
  currentPath,
  sections,
  children,
}: LegalLayoutProps) {
  const { t } = useI18n()
  const { state, user, isAdmin } = useAuth()
  const signedIn = state.status === 'authenticated'
  const appTarget = isAdmin ? '/admin' : homePath(user)
  const native = isNativePlatform()
  const backTarget = native ? (signedIn ? appTarget : '/login') : '/'
  const backLabel = native && !signedIn ? t('legal.backToSignIn') : 'Back to LingoTrack'

  useEffect(() => {
    window.scrollTo(0, 0)
    const previousTitle = document.title
    document.title = `${pageTitle} — LingoTrack`
    return () => {
      document.title = previousTitle
    }
  }, [pageTitle])

  return (
    <div className="legal-page">
      <a className="skip-link" href="#legal-main">
        {t('common.skipToContent')}
      </a>

      <header className="l-nav">
        <div className="container l-nav-in">
          <Logo to={backTarget} />
          <nav className="legal-nav-links" aria-label="Legal navigation">
            <Link
              to="/privacy-policy"
              aria-current={currentPath === '/privacy-policy' ? 'page' : undefined}
              className={currentPath === '/privacy-policy' ? 'is-active' : undefined}
            >
              <Shield size={16} aria-hidden />
              <span>{t('legal.privacy')}</span>
            </Link>
            <Link
              to="/terms-of-service"
              aria-current={currentPath === '/terms-of-service' ? 'page' : undefined}
              className={currentPath === '/terms-of-service' ? 'is-active' : undefined}
            >
              <FileText size={16} aria-hidden />
              <span>{t('legal.terms')}</span>
            </Link>
          </nav>
          {!native && (
            <div className="l-actions">
              <SoundToggle />
              <Link to={signedIn ? appTarget : '/login'} className="btn btn-go btn-sm">
                {signedIn ? t('landing.openApp') : t('landing.login')}
              </Link>
            </div>
          )}
        </div>
      </header>

      <main id="legal-main" className="container legal-shell" tabIndex={-1}>
        <div className="legal-breadcrumb">
          <Link to={backTarget} className="btn btn-soft btn-sm">
            <ArrowLeft size={16} aria-hidden />
            <span>{backLabel}</span>
          </Link>
        </div>

        <article className="card legal-card">
          <header className="legal-hero">
            <span className="chip">{badge}</span>
            <h1>{headline}</h1>
            <p className="lead">{lead}</p>
            <dl className="legal-meta">
              <div>
                <dt>Operator</dt>
                <dd>LingoTrack (Independent Project, India)</dd>
              </div>
              <div>
                <dt>Effective Date</dt>
                <dd>{effectiveDate}</dd>
              </div>
              <div>
                <dt>Official URL</dt>
                <dd>
                  <a href={canonicalUrl} rel="noopener noreferrer">
                    {canonicalUrl}
                  </a>
                </dd>
              </div>
              <div>
                <dt>Contact</dt>
                <dd>
                  <a href="mailto:rathikpoojary948@gmail.com">rathikpoojary948@gmail.com</a>
                </dd>
              </div>
            </dl>
          </header>

          {sections.length > 0 && (
            <nav className="legal-toc" aria-label="On this page">
              <p className="eyebrow">Quick contents</p>
              <ul>
                {sections.map((s) => (
                  <li key={s.id}>
                    <a href={`#${s.id}`}>{s.label}</a>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          <div className="legal-body">{children}</div>
        </article>
      </main>

      {!native && (
        <footer className="l-foot">
          <div className="container l-foot-in">
            <Logo />
            <nav aria-label="Footer">
              <Link to="/">{t('login.back')}</Link>
              <Link to="/privacy-policy">{t('legal.privacy')}</Link>
              <Link to="/terms-of-service">{t('legal.terms')}</Link>
              <Link to={signedIn ? appTarget : '/login'}>{signedIn ? t('landing.openApp') : t('landing.login')}</Link>
              <a href="mailto:rathikpoojary948@gmail.com">Contact</a>
            </nav>
            <p className="small muted">{t('landing.foot.privacy')}</p>
          </div>
        </footer>
      )}
    </div>
  )
}
