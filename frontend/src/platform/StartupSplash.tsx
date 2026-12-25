import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { SplashScreen } from '@capacitor/splash-screen'
import { useAuth } from '../auth/auth'
import { useI18n } from '../i18n/i18n'
import { Mascot } from '../ui/Mascot'
import { useReducedMotion } from '../ui/primitives'

export const COLD_SPLASH_MS = 2000
export const REDUCED_SPLASH_MS = 600
export const SPLASH_EXIT_MS = 240

interface GreetingPill {
  word: string
  lang: string
  tone: 'cream' | 'coral' | 'mint' | 'violet' | 'aqua' | 'gold'
  style: { top?: string; bottom?: string; left?: string; right?: string; rotate: number }
  secondary?: boolean
}

const SPLASH_GREETINGS: GreetingPill[] = [
  { word: 'Hello', lang: 'en', tone: 'cream', style: { top: '6px', left: '10px', rotate: -4 } },
  { word: 'नमस्ते', lang: 'hi', tone: 'coral', style: { top: '12px', right: '8px', rotate: 4 } },
  { word: 'Bonjour', lang: 'fr', tone: 'violet', style: { top: '86px', left: '-2px', rotate: -3 } },
  { word: 'ನಮಸ್ಕಾರ', lang: 'kn', tone: 'mint', style: { top: '92px', right: '0px', rotate: 3 } },
  { word: 'こんにちは', lang: 'ja', tone: 'aqua', style: { bottom: '28px', left: '8px', rotate: 3 } },
  { word: 'Hola', lang: 'es', tone: 'gold', style: { bottom: '24px', right: '14px', rotate: -3 } },
  { word: '안녕하세요', lang: 'ko', tone: 'cream', style: { top: '-8px', left: '36%', rotate: -2 }, secondary: true },
  { word: 'مرحبًا', lang: 'ar', tone: 'mint', style: { bottom: '-4px', left: '39%', rotate: 2 }, secondary: true },
]

let coldSplashCompleted = false

export function resetColdSplashForTests() {
  coldSplashCompleted = false
}

export function hasCompletedColdSplash(): boolean {
  return coldSplashCompleted
}

interface StartupSplashProps {
  /** Override minimum animation duration (useful in tests). */
  durationMs?: number
  /** Auth status from useAuth; if omitted, resolves immediately after animation completes. */
  authLoading?: boolean
  onFinish: () => void
}

export function StartupSplash({ durationMs, authLoading = false, onFinish }: StartupSplashProps) {
  const { t } = useI18n()
  const reduce = useReducedMotion()
  const [animDone, setAnimDone] = useState(false)
  const [exiting, setExiting] = useState(false)
  const effectiveDuration = durationMs ?? (reduce ? REDUCED_SPLASH_MS : COLD_SPLASH_MS)

  useEffect(() => {
    let raf = 0
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      raf = window.requestAnimationFrame(() => {
        void SplashScreen.hide({ fadeOutDuration: 220 }).catch(() => {})
      })
    } else {
      void SplashScreen.hide({ fadeOutDuration: 220 }).catch(() => {})
    }
    return () => {
      if (raf && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(raf)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => setAnimDone(true), effectiveDuration)
    return () => window.clearTimeout(timer)
  }, [effectiveDuration])

  useEffect(() => {
    if (!animDone || authLoading) return
    setExiting(true)
    const exitDelay = reduce ? 60 : SPLASH_EXIT_MS
    const doneTimer = window.setTimeout(() => {
      coldSplashCompleted = true
      onFinish()
    }, exitDelay)
    return () => window.clearTimeout(doneTimer)
  }, [animDone, authLoading, onFinish, reduce])

  return (
    <motion.div
      className="native-splash"
      data-testid="native-startup-splash"
      role="status"
      aria-live="polite"
      aria-label="LingoTrack startup"
      initial={reduce ? false : { opacity: 1 }}
      animate={{ opacity: exiting ? 0 : 1 }}
      transition={{ duration: (reduce ? 60 : SPLASH_EXIT_MS) / 1000, ease: 'easeOut' }}
    >
      <div className="native-splash-clouds" aria-hidden>
        <span className="native-cloud native-cloud-a" />
        <span className="native-cloud native-cloud-b" />
        <span className="native-cloud native-cloud-c" />
      </div>

      <div className="native-splash-inner">
        <div className="native-splash-stage">
          <motion.div
            className="native-splash-halo"
            initial={reduce ? false : { opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            aria-hidden
          />

          <motion.div
            className="native-splash-mascot"
            initial={reduce ? false : { opacity: 0, scale: 0.42, y: 34 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 280, damping: 16, mass: 0.85 }}
          >
            <Mascot mood="celebrate" size={124} float={!reduce} label="Lumo" />
          </motion.div>

          {SPLASH_GREETINGS.map((item, idx) => (
            <motion.span
              key={item.word}
              lang={item.lang}
              dir={item.lang === 'ar' ? 'rtl' : undefined}
              className={`native-splash-greeting tone-${item.tone} ${item.secondary ? 'is-secondary' : ''}`}
              style={{
                top: item.style.top,
                bottom: item.style.bottom,
                left: item.style.left,
                right: item.style.right,
              }}
              initial={reduce ? false : { opacity: 0, scale: 0.65, y: 10, rotate: item.style.rotate }}
              animate={{ opacity: 1, scale: 1, y: 0, rotate: item.style.rotate }}
              transition={
                reduce
                  ? { duration: 0 }
                  : { duration: 0.42, delay: 0.22 + idx * 0.085, ease: [0.22, 1, 0.36, 1] }
              }
            >
              {item.word}
            </motion.span>
          ))}
        </div>

        <motion.div
          className="native-splash-brand"
          initial={reduce ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reduce ? { duration: 0 } : { duration: 0.48, delay: 0.48, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="native-splash-logo-row">
            <span className="native-splash-emblem" aria-hidden>
              <Mascot mood="idle" size={30} />
            </span>
            <h1 className="native-splash-title">{t('app.name')}</h1>
          </div>
          <p className="native-splash-tagline">{t('splash.tagline')}</p>
          <AnimatePresence>
            {animDone && authLoading && (
              <motion.p
                className="native-splash-status"
                initial={reduce ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                {t('splash.waking')}
              </motion.p>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
    </motion.div>
  )
}

export function NativeColdLaunchGate({
  enabled,
  durationMs,
}: {
  enabled: boolean
  durationMs?: number
}) {
  const { state } = useAuth()
  const [visible, setVisible] = useState(() => enabled && !coldSplashCompleted)
  const finish = useCallback(() => setVisible(false), [])

  useEffect(() => {
    if (!enabled) setVisible(false)
  }, [enabled])

  if (!enabled || !visible) return null

  return (
    <StartupSplash
      durationMs={durationMs}
      authLoading={state.status === 'loading'}
      onFinish={finish}
    />
  )
}
