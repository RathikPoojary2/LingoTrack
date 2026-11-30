import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import { Menu, Mic, Puzzle, Link2, Hammer, TrendingUp, X } from 'lucide-react'
import { useAuth } from '../../auth/auth'
import { useI18n } from '../../i18n/i18n'
import { useVisitorLanguage } from '../../i18n/visitor'
import { Logo } from '../../ui/Logo'
import { Mascot, type MascotMood } from '../../ui/Mascot'
import { SoundToggle } from '../../ui/SoundToggle'
import { HeroWorld, Sparkles } from '../../ui/scenes'

// Below-the-fold interactive sections load after the hero so the first paint stays light on phones
// (the sample lesson brings the drag-and-drop library with it).
const AdventureMapPreview = lazy(() => import('./AdventureMapPreview').then((m) => ({ default: m.AdventureMapPreview })))
const LanguagePreview = lazy(() => import('./LanguagePreview').then((m) => ({ default: m.LanguagePreview })))
const SampleLesson = lazy(() => import('./SampleLesson').then((m) => ({ default: m.SampleLesson })))
const Placeholder = ({ h }: { h: number }) => <div className="skeleton" style={{ height: h }} role="status" aria-label="Loading" />

const FLOATERS = [
  { text: 'Hallo', lang: 'de', x: '4%', y: '8%', delay: 0, rot: -6, depth: -12 },
  { text: 'Danke', lang: 'de', x: '62%', y: '2%', delay: 0.6, rot: 5, depth: -8 },
  { text: 'Guten Tag', lang: 'de', x: '58%', y: '64%', delay: 1.1, rot: -4, depth: -14 },
  { text: 'Wasser', lang: 'de', x: '2%', y: '66%', delay: 1.6, rot: 4, depth: -9 },
  { text: 'Bitte', lang: 'de', x: '36%', y: '86%', delay: 2.1, rot: -3, depth: -11 },
]

const FEATURES = [
  { icon: Mic, key: 'speak' },
  { icon: Puzzle, key: 'solve' },
  { icon: Link2, key: 'connect' },
  { icon: Hammer, key: 'build' },
  { icon: TrendingUp, key: 'progress' },
] as const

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
  const [bubble, setBubble] = useState(0)
  const bubbles = ['landing.mascot.hi', 'landing.mascot.hi2', 'landing.mascot.hi3', 'landing.mascot.hi4'] as const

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
        <section className="hero" id="hero" aria-labelledby="hero-h">
          <HeroWorld />
          <Sparkles count={10} />
          <div className="container hero-in">
            <div className="hero-copy">
              <p className="eyebrow">{t('landing.eyebrow')}</p>
              <h1 id="hero-h">{t('landing.headline')}</h1>
              <p className="lead">{t('landing.lead')}</p>
              <div className="row">
                {cta}
                <a className="btn btn-soft btn-lg" href="#try">{t('landing.trySample')}</a>
              </div>
              <p className="muted small">{t('landing.free')}</p>
            </div>
            <div className="hero-art">
              {FLOATERS.map((f) => (
                <motion.span key={f.text} className="floater" lang={f.lang} style={{ left: f.x, top: f.y, rotate: f.rot }} animate={{ y: [0, f.depth, 0] }} transition={{ duration: 3.4 + f.depth / -10, delay: f.delay, repeat: Infinity, ease: 'easeInOut' }} aria-hidden>
                  {f.text}
                </motion.span>
              ))}
              <button
                type="button"
                className="hero-mascot"
                aria-label={t('landing.mascot.label')}
                onClick={() => { setMood('celebrate'); setBubble((b) => b + 1); setTimeout(() => setMood('greeting'), 1400) }}
                onPointerEnter={() => setMood('speaking')}
                onPointerLeave={() => setMood('greeting')}
              >
                <Mascot mood={mood} size={240} float />
              </button>
              <motion.p key={bubble} className="speech hero-speech" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} role="status">
                {t(bubbles[bubble % bubbles.length])}
              </motion.p>
            </div>
          </div>
        </section>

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
            <Link to="/login">{t('landing.login')}</Link>
          </nav>
          <p className="small muted">{t('landing.foot.privacy')}</p>
        </div>
      </footer>
    </div>
  )
}
