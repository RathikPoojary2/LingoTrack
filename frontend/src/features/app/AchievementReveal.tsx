import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useI18n } from '../../i18n/i18n'
import type { AchievementItem } from '../../api/types'
import { registerBackOverlay } from '../../platform/nativeLifecycle'
import { Mascot } from '../../ui/Mascot'
import { AnimatedNumber, Confetti } from '../../ui/primitives'
import { AchievementIcon } from './AchievementIcon'
import { Showcase3D } from '../../ui/three/Showcase3D'

/**
 * The reward moment for a badge the server has confirmed. It is only a celebration: the badge was already awarded by the
 * backend before this is shown, and closing or replaying the animation changes nothing. `xp` is the server-confirmed XP of the session.
 */
export function AchievementReveal({ items, xp, onDone }: { items: AchievementItem[]; xp?: number; onDone: () => void }) {
  const { t } = useI18n()
  const [index, setIndex] = useState(0)
  const button = useRef<HTMLButtonElement>(null)
  const item = items[index]

  useEffect(() => {
    if (!item) return
    button.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onDone() }
    window.addEventListener('keydown', onKey)
    const unregisterOverlay = registerBackOverlay(onDone)
    return () => {
      window.removeEventListener('keydown', onKey)
      unregisterOverlay()
    }
  }, [onDone, index, item])

  if (!item) return null
  const last = index >= items.length - 1
  return (
    <div className="reveal-backdrop">
      <AnimatePresence mode="wait">
        <motion.div
          key={item.code}
          className="reveal-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reveal-h"
          initial={{ opacity: 0, scale: 0.85, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.9 }}
          transition={{ type: 'spring', stiffness: 260, damping: 20 }}
        >
          <Confetti count={36} />
          <div className="reveal-stage"><Showcase3D kind="gem" color="#f6b93b" label={t('show.gem')} /><Mascot mood="achievement" size={120} float /></div>
          <p className="eyebrow">{t('ach.unlocked')}</p>
          <div className="reveal-badge"><AchievementIcon name={item.icon} earned size={44} /></div>
          <h2 id="reveal-h">{item.name}</h2>
          <p>{item.description}</p>
          {xp ? <span className="chip chip-gold">+<AnimatedNumber value={xp} /> XP</span> : null}
          <button
            ref={button}
            type="button"
            className="btn btn-go btn-lg"
            onClick={() => (last ? onDone() : setIndex((i) => i + 1))}
          >
            {t('action.continue')}
          </button>
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
