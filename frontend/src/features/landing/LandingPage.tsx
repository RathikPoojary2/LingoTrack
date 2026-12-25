import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import { Download, Menu, Mic, Puzzle, Link2, Hammer, TrendingUp, X } from 'lucide-react'
import { useAuth } from '../../auth/auth'
import { useI18n } from '../../i18n/i18n'
import { useVisitorLanguage } from '../../i18n/visitor'
import { Logo } from '../../ui/Logo'
import { Mascot, type MascotMood } from '../../ui/Mascot'
import { SoundToggle } from '../../ui/SoundToggle'
import { GravityHero } from './gravity/GravityHero'

// Below-the-fold interactive sections load after the hero so the first paint stays light on phones
// (the sample lesson brings the drag-and-drop library with it).
const AdventureMapPreview = lazy(() => import('./AdventureMapPreview').then((m) => ({ default: m.AdventureMapPreview })))
const LanguagePreview = lazy(() => import('./LanguagePreview').then((m) => ({ default: m.LanguagePreview })))
const SampleLesson = lazy(() => import('./SampleLesson').then((m) => ({ default: m.SampleLesson })))
const Placeholder = ({ h }: { h: number }) => <div className="skeleton" style={{ height: h }} role="status" aria-label="Loading" />

const FEATURES = [
  { icon: Mic, key: 'speak' },
  { icon: Puzzle, key: 'solve' },
  { icon: Link2, key: 'connect' },
  { icon: Hammer, key: 'build' },
  { icon: TrendingUp, key: 'progress' },
] as const

export const ANDROID_BETA_APK_URL =
  'https://github.com/RathikPoojary2/LingoTrack/releases/download/v1.0.0-beta/LingoTrack-v1.0.0-beta.apk'

function AndroidIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M17.6 9.48l1.84-3.18c.16-.31.04-.69-.26-.85-.29-.15-.65-.06-.83.22l-1.88 3.24a11.43 11.43 0 0 0-8.94 0L5.65 5.67c-.19-.28-.54-.37-.83-.22-.3.16-.42.54-.26.85l1.84 3.18C4.07 10.74 2.48 13.06 2.25 15.8h19.5c-.23-2.74-1.82-5.06-4.15-6.32zM8.5 13.6a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm7 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2zM5 17.2v4.3c0 .83.67 1.5 1.5 1.5S8 22.33 8 21.5v-4.3H5zm11 0v4.3c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5v-4.3h-3zM2.5 16.5C1.67 16.5 1 17.17 1 18v3.5c0 .83.67 1.5 1.5 1.5S4 22.33 4 21.5V18c0-.83-.67-1.5-1.5-1.5zm19 0c-.83 0-1.5.67-1.5 1.5v3.5c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5V18c0-.83-.67-1.5-1.5-1.5z" />
    </svg>
  )
}

function LanguageSwitch() {
  const { language, setLanguage } = useVisitorLanguage()
  return (
    <div className="lang-switch" role="group" aria-label="Language">
      <button type="button" aria-pressed={language === 'en'} onClick={() => setLanguage('en')} lang="en">EN</button>
      <button type="button" aria-pressed={language === 'hi'} onClick={() => setLanguage('hi')} lang="hi">हिन्दी</button>
    </div>
  )
}

export default function LandingPage() {
  const { t } = useI18n()
  const { state, isAdmin } = useAuth()
  const signedIn = state.status === 'authenticated'
  const [menu, setMenu] = useState(false)
  const [mood, setMood] = useState<MascotMood>('greeting')

  const cta = signedIn ? (
    <Link className="btn btn-go btn-lg" to={isAdmin ? '/admin' : '/app'}>{isAdmin ? 'Open admin portal' : t('landing.openApp')}</Link>
  ) : (
    <Link className="btn btn-go btn-lg" to="/login">{t('landing.start')}</Link>
  )

  return (
    <div className="landing">
      <a className="skip-link" href="#hero">{t('common.skipToContent')}</a>
      <header className="l-nav">
        <div className="container l-nav-in">
          <Logo />
          <nav className={`l-links ${menu ? 'is-open' : ''}`} aria-label={t('common.mainNav')}>
            <a href="#try" onClick={() => setMenu(false)}>{t('landing.nav.try')}</a>
            <a href="#map" onClick={() => setMenu(false)}>{t('landing.nav.map')}</a>
            <a href="#features" onClick={() => setMenu(false)}>{t('landing.nav.features')}</a>
            <a href="#download" onClick={() => setMenu(false)}>{t('landing.nav.android')}</a>
            <Link to={signedIn ? '/app' : '/login'} className="btn btn-soft btn-sm" onClick={() => setMenu(false)}>{signedIn ? t('landing.openApp') : t('landing.login')}</Link>
            {!signedIn && <Link to="/login" className="btn btn-go btn-sm" onClick={() => setMenu(false)}>{t('landing.startShort')}</Link>}
          </nav>
          <div className="l-actions">
            <LanguageSwitch />
            <SoundToggle />
            <button type="button" className="icon-btn l-burger" aria-expanded={menu} aria-label={menu ? t('common.menu.close') : t('common.menu.open')} onClick={() => setMenu((m) => !m)}>
              {menu ? <X size={22} aria-hidden /> : <Menu size={22} aria-hidden />}
            </button>
          </div>
        </div>
      </header>

      <main>
        <GravityHero cta={cta} mood={mood} onMoodChange={setMood} />

        <section className="container l-section" id="languages" aria-labelledby="langs-h">
          <h2 id="langs-h">{t('landing.languages.title')}</h2>
          <p className="lead">{t('landing.languages.lead')}</p>
          <Suspense fallback={<Placeholder h={160} />}><LanguagePreview /></Suspense>
        </section>

        <section className="container l-section" id="try" aria-labelledby="try-h">
          <h2 id="try-h">{t('landing.sample.title')}</h2>
          <p className="lead">{t('landing.sample.lead')}</p>
          <Suspense fallback={<Placeholder h={420} />}><SampleLesson onMood={setMood} /></Suspense>
        </section>

        <section className="container l-section" id="map" aria-labelledby="map-h">
          <h2 id="map-h">{t('landing.map.title')}</h2>
          <p className="lead">{t('landing.map.lead')}</p>
          <Suspense fallback={<Placeholder h={340} />}><AdventureMapPreview /></Suspense>
        </section>

        <section className="container l-section" id="features" aria-labelledby="feat-h">
          <h2 id="feat-h">{t('landing.features.title')}</h2>
          <ul className="feature-grid">
            {FEATURES.map(({ icon: Icon, key }, i) => (
              <motion.li key={key} className={`panel feature panel-${i % 3}`} initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-30px' }} transition={{ delay: i * 0.06 }} whileHover={{ y: -4, rotate: i % 2 ? 0.6 : -0.6 }}>
                <span className="feature-icon" aria-hidden><Icon size={30} /></span>
                <h3>{t(`feature.${key}.title` as const)}</h3>
                <p className="muted">{t(`feature.${key}.text` as const)}</p>
              </motion.li>
            ))}
          </ul>
        </section>

        <section className="container l-section" id="download" aria-labelledby="android-h">
          <div className="panel android-beta-card">
            <div className="android-beta-main">
              <p className="eyebrow android-beta-eyebrow">
                <span className="android-badge-icon" aria-hidden><AndroidIcon /></span>
                <span>{t('landing.android.eyebrow')}</span>
              </p>
              <h2 id="android-h">{t('landing.android.title')}</h2>
              <p className="lead">{t('landing.android.lead')}</p>
              <div className="row android-meta-chips" aria-label="Android app details">
                <span className="chip chip-sky">{t('landing.android.version')}</span>
                <span className="chip chip-gold">{t('landing.android.size')}</span>
                <span className="chip chip-green">{t('landing.android.os')}</span>
              </div>
              <div className="android-beta-actions">
                <a
                  className="btn btn-teal btn-lg android-dl-btn"
                  href={ANDROID_BETA_APK_URL}
                  download="LingoTrack-v1.0.0-beta.apk"
                  rel="noopener noreferrer"
                >
                  <AndroidIcon />
                  <span>{t('landing.android.download')}</span>
                  <Download size={20} aria-hidden />
                </a>
              </div>
            </div>
            <div className="android-beta-guide">
              <h3>{t('landing.android.stepsTitle')}</h3>
              <ol className="android-install-steps">
                <li>{t('landing.android.step1')}</li>
                <li>{t('landing.android.step2')}</li>
                <li>{t('landing.android.step3')}</li>
              </ol>
              <p className="android-beta-notice" role="note">
                {t('landing.android.notice')}
              </p>
            </div>
          </div>
        </section>

        <section className="container l-section">
          <div className="panel cta-card">
            <Mascot mood="celebrate" size={140} float />
            <div>
              <h2>{t('landing.cta.title')}</h2>
              <p className="lead">{t('landing.cta.lead')}</p>
              {cta}
            </div>
          </div>
        </section>
      </main>

      <footer className="l-foot">
        <div className="container l-foot-in">
          <Logo />
          <nav aria-label="Footer">
            <a href="#try">{t('landing.nav.try')}</a>
            <a href="#map">{t('landing.nav.map')}</a>
            <a href="#features">{t('landing.nav.features')}</a>
            <a href="#download">{t('landing.nav.android')}</a>
            <Link to="/privacy-policy">{t('legal.privacy')}</Link>
            <Link to="/terms-of-service">{t('legal.terms')}</Link>
            <Link to="/login">{t('landing.login')}</Link>
          </nav>
          <p className="small muted">{t('landing.foot.privacy')}</p>
        </div>
      </footer>
    </div>
  )
}
