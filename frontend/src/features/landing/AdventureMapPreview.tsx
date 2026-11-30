import { useState } from 'react'
import { motion } from 'motion/react'
import { Check, Lock, Play, Star } from 'lucide-react'
import { useI18n } from '../../i18n/i18n'
import { Mascot } from '../../ui/Mascot'
import { useReducedMotion } from '../../ui/primitives'
import { RegionScene } from '../../ui/scenes'

/** A picture of what the path looks like. It is an illustration, not the visitor's progress. */
const STOPS = [
  { id: 'greetings', title: 'Greetings', blurb: 'Say hello and goodbye like a local.', state: 'completed', x: 70, y: 250 },
  { id: 'introductions', title: 'Introductions', blurb: 'Tell people your name and ask theirs.', state: 'current', x: 200, y: 170 },
  { id: 'numbers', title: 'Numbers', blurb: 'Count, add up and say your age.', state: 'available', x: 330, y: 230 },
  { id: 'cafe', title: 'At the Café', blurb: 'Order a coffee and ask for the bill.', state: 'locked', x: 460, y: 130 },
  { id: 'talk', title: 'Simple Conversations', blurb: 'Keep a conversation going in German.', state: 'locked', x: 590, y: 200 },
] as const

export function AdventureMapPreview() {
  const { t } = useI18n()
  const [active, setActive] = useState<(typeof STOPS)[number]['id']>('introductions')
  const reduce = useReducedMotion()
  const stop = STOPS.find((s) => s.id === active) ?? STOPS[1]
  const path = STOPS.reduce((acc, s, i) => (i === 0 ? `M${s.x} ${s.y}` : `${acc} Q${(STOPS[i - 1].x + s.x) / 2} ${i % 2 ? 90 : 300} ${s.x} ${s.y}`), '')
  const stateLabel = (s: (typeof STOPS)[number]['state']) =>
    s === 'current' ? t('map.preview.current') : s === 'completed' ? t('map.preview.completed') : s === 'available' ? t('map.preview.available') : t('map.preview.locked')

  return (
    <div className="map-preview panel">
      <div className="map-canvas">
        <RegionScene kind="woods" className="map-scene" />
        <svg viewBox="0 0 660 330" aria-hidden focusable="false" className="map-svg">
          <path d={path} fill="none" stroke="#f6f9fd" strokeWidth="22" strokeLinecap="round" />
          <path d={path} fill="none" stroke="#c9d8ea" strokeWidth="12" strokeLinecap="round" />
          <path d={path} fill="none" stroke="#7560d9" strokeWidth="4" strokeLinecap="round" strokeDasharray="2 14" />
        </svg>
        {STOPS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`map-stop map-${s.state} ${active === s.id ? 'is-active' : ''}`}
            style={{ left: `${(s.x / 660) * 100}%`, top: `${(s.y / 330) * 100}%` }}
            onClick={() => setActive(s.id)}
            aria-pressed={active === s.id}
            aria-label={`${s.title}: ${stateLabel(s.state)}. ${s.blurb}`}
          >
            {s.state === 'completed' && <Check size={26} strokeWidth={3.5} aria-hidden />}
            {s.state === 'current' && <Play size={24} fill="currentColor" aria-hidden />}
            {s.state === 'available' && <Star size={26} fill="currentColor" aria-hidden />}
            {s.state === 'locked' && <Lock size={22} aria-hidden />}
          </button>
        ))}
        <motion.div
          className="map-mascot"
          animate={{ left: `${(stop.x / 660) * 100}%`, top: `${((stop.y - 64) / 330) * 100}%` }}
          transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 170, damping: 16 }}
          aria-hidden
        >
          <Mascot mood={stop.state === 'locked' ? 'sleep' : 'celebrate'} size={64} />
        </motion.div>
      </div>
      <div className="map-caption" aria-live="polite">
        <h3>{stop.title}</h3>
        <p className="muted">{stop.blurb}</p>
        <ul className="legend" aria-label="Legend">
          <li><span className="dot completed" /> {t('map.preview.completed')}</li>
          <li><span className="dot current" /> {t('map.preview.current')}</li>
          <li><span className="dot available" /> {t('map.preview.available')}</li>
          <li><span className="dot locked" /> {t('map.preview.locked')}</li>
        </ul>
      </div>
    </div>
  )
}
