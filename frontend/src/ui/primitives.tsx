import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { animate, AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { RefreshCw, Sparkles } from 'lucide-react'
import type { UseQueryResult } from '@tanstack/react-query'
import { ApiError } from '../api/client'
import { useI18n } from '../i18n/i18n'
import { Mascot, type MascotMood } from './Mascot'
import { RegionScene, type SceneKind } from './worlds'

export { useReducedMotion }

/* ---------- animated number (count-up; instant under reduced motion) ---------- */
export function AnimatedNumber({ value, duration = 0.9 }: { value: number; duration?: number }) {
  const reduce = useReducedMotion()
  const [shown, setShown] = useState(reduce ? value : 0)
  const prev = useRef(reduce ? value : 0)
  useEffect(() => {
    if (reduce) {
      setShown(value)
      prev.current = value
      return
    }
    const controls = animate(prev.current, value, {
      duration,
      ease: 'easeOut',
      onUpdate: (v) => setShown(Math.round(v)),
    })
    prev.current = value
    return () => controls.stop()
  }, [value, duration, reduce])
  return <span>{shown.toLocaleString()}</span>
}

/* ---------- progress bar ---------- */
export function ProgressBar({ value, label, tone = 'green' }: { value: number; label: string; tone?: 'green' | 'gold' }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)))
  return (
    <div
      className={`progress ${tone === 'gold' ? 'progress-gold' : ''}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
    >
      <span style={{ width: `${pct}%` }} />
    </div>
  )
}

/* ---------- world header: a themed banner for each destination ---------- */
export function WorldHead({ kind, children, aside }: { kind: SceneKind; children: ReactNode; aside?: ReactNode }) {
  return (
    <header className="world-head">
      <RegionScene kind={kind} className="world-head-scene" />
      <div className="world-head-body"><div className="world-head-main">{children}</div>{aside}</div>
    </header>
  )
}

/* ---------- loading / error / empty ---------- */
/** A tiny magic orbit with Lumo instead of a generic spinner (purely visual; the status text is announced separately). */
export function MagicLoader() {
  return (
    <div className="magic-loader" aria-hidden>
      <Mascot mood="loading" size={88} />
    </div>
  )
}

export function LoadingBlock({ rows = 3, label }: { rows?: number; label?: string }) {
  const { t } = useI18n()
  label ??= t('common.loading')
  return (
    <div className="stack" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{label}</span>
      <MagicLoader />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" style={{ height: i === 0 ? 44 : 72 }} />
      ))}
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useI18n()
  const api = error instanceof ApiError ? error : null
  const message = api?.message ?? t('error.generic')
  const mood: MascotMood = api?.network ? 'sleep' : 'incorrect'
  return (
    <div className="state panel" role="alert">
      <Mascot mood={mood} size={110} />
      <h3>{api?.network ? t('error.offline') : t('error.title')}</h3>
      <p>{message}</p>
      {onRetry && (api === null || api.isRetryable || api.status === 0) && (
        <button type="button" className="btn btn-soft" onClick={onRetry}>
          <RefreshCw size={18} aria-hidden /> {t('common.retry')}
        </button>
      )}
    </div>
  )
}

export function EmptyState({
  title,
  children,
  action,
  mood = 'thinking',
}: {
  title: string
  children?: ReactNode
  action?: ReactNode
  mood?: MascotMood
}) {
  return (
    <div className="state panel">
      <Mascot mood={mood} size={120} float />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}

/** Renders the right state for a react-query result: skeleton, error with retry, or the data. */
export function QueryView<T>({
  query,
  rows,
  children,
}: {
  query: UseQueryResult<T>
  rows?: number
  children: (data: T) => ReactNode
}) {
  if (query.isPending) return <LoadingBlock rows={rows} />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  return <>{children(query.data)}</>
}

/* ---------- toasts ---------- */
interface ToastApi {
  show: (message: string) => void
}
const ToastContext = createContext<ToastApi>({ show: () => {} })

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; message: string }[]>([])
  const idRef = useRef(0)
  const show = useCallback((message: string) => {
    const id = ++idRef.current
    setItems((list) => [...list, { id, message }])
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), 3500)
  }, [])
  const value = useMemo(() => ({ show }), [show])
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div
              key={t.id}
              className="toast"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              {t.message}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  )
}
export const useToast = () => useContext(ToastContext)

/* ---------- celebration: confetti burst + floating XP ---------- */
const CONFETTI = ['#4f46e5', '#22c55e', '#fbbf24', '#f43f5e', '#38bdf8', '#a78bfa']

export function Confetti({ count = 28 }: { count?: number }) {
  const reduce = useReducedMotion()
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        id: i,
        x: (Math.random() - 0.5) * 520,
        y: -120 - Math.random() * 260,
        rotate: Math.random() * 540 - 270,
        color: CONFETTI[i % CONFETTI.length],
        size: 8 + Math.random() * 8,
        delay: Math.random() * 0.15,
      })),
    [count],
  )
  if (reduce) {
    return (
      <div className="confetti confetti-static" aria-hidden>
        <Sparkles size={40} color="#f59e0b" />
      </div>
    )
  }
  return (
    <div className="confetti" aria-hidden>
      {pieces.map((p) => (
        <motion.i
          key={p.id}
          style={{ background: p.color, width: p.size, height: p.size * 0.6 }}
          initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }}
          animate={{ x: p.x, y: [0, p.y, p.y + 420], opacity: [1, 1, 0], rotate: p.rotate }}
          transition={{ duration: 1.7, delay: p.delay, ease: 'easeOut' }}
        />
      ))}
    </div>
  )
}

export function XpPop({ amount, trigger }: { amount: number; trigger: number }) {
  const reduce = useReducedMotion()
  return (
    <AnimatePresence>
      {amount > 0 && (
        <motion.div
          key={trigger}
          className="xp-pop"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.6 }}
          animate={reduce ? { opacity: 1 } : { opacity: [0, 1, 1, 0], y: -46, scale: [0.6, 1.25, 1, 1] }}
          transition={{ duration: reduce ? 0.2 : 1.4 }}
          aria-hidden
        >
          +{amount} XP
        </motion.div>
      )}
    </AnimatePresence>
  )
}
