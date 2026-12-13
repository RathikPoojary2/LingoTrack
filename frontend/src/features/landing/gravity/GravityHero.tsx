import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '../../../i18n/i18n'
import { Mascot, type MascotMood } from '../../../ui/Mascot'
import { Sparkles } from '../../../ui/scenes'
import { GravityObject, GravityProvider } from './GravityObject'
import { FlagTokenObject, LanguageObject, LetterTokenObject, ORNAMENTS, OrnamentObject, SpeechBubbleObject } from './HeroObjects'
import {
  FLAG_TOKENS,
  HERO_BUBBLES,
  LANGUAGE_OBJECTS,
  LETTER_TOKENS,
  detectCompactViewport,
} from './gravityConfig'
import { packCollage, type CollagePackInput, type CollagePackResult, type CollageTier } from './packCollage'
import { useGravityPhysics } from './useGravityPhysics'

interface GravityHeroProps {
  cta: ReactNode
  mood: MascotMood
  onMoodChange: (next: MascotMood) => void
}

function isEmptyHeroTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true
  if (
    target.closest(
      'a, button, input, select, textarea, [role="button"], [role="link"], [data-gravity-id], .hero-editorial',
    )
  ) {
    return false
  }
  return true
}

export function GravityHero({ cta, mood, onMoodChange }: GravityHeroProps) {
  const { t } = useI18n()
  const physics = useGravityPhysics()
  const [compact, setCompact] = useState<boolean>(() => detectCompactViewport())
  const [bubbleIdx, setBubbleIdx] = useState(0)
  const [showHint, setShowHint] = useState(false)
  const [hintText, setHintText] = useState<string | null>(null)
  const [repackSeq, setRepackSeq] = useState(0)
  const [collageLayout, setCollageLayout] = useState<CollagePackResult>({ positions: {}, height: 0 })

  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null)
  const moodTimerRef = useRef<number | null>(null)
  const modeHintTimerRef = useRef<number | null>(null)
  const playgroundRef = useRef<HTMLDivElement | null>(null)
  const slotRefs = useRef<Map<string, HTMLDivElement>>(new Map())

  const bubbles = ['landing.mascot.hi', 'landing.mascot.hi2', 'landing.mascot.hi3', 'landing.mascot.hi4'] as const

  const setSlotRef = useCallback((id: string, node: HTMLDivElement | null) => {
    if (node) {
      slotRefs.current.set(id, node)
    } else {
      slotRefs.current.delete(id)
    }
  }, [])

  useEffect(() => {
    const onResize = () => setCompact(detectCompactViewport())
    window.addEventListener('resize', onResize, { passive: true })
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Subtle temporary hint that fades out automatically (never a permanent instruction panel)
  useEffect(() => {
    if (physics.reducedMotion) return
    const showTimer = window.setTimeout(() => setShowHint(true), 1200)
    const hideTimer = window.setTimeout(() => setShowHint(false), 6800)
    return () => {
      window.clearTimeout(showTimer)
      window.clearTimeout(hideTimer)
    }
  }, [physics.reducedMotion])

  const flashModeHint = useCallback((mode: 'normal' | 'reverse' | 'zero') => {
    const label =
      mode === 'reverse'
        ? 'Gravity reversed! Right-click sky for zero gravity.'
        : mode === 'zero'
          ? 'Zero gravity! Float & toss freely (right-click for normal).'
          : 'Normal gravity! Double-click sky or press Esc to restore.'
    setHintText(label)
    setShowHint(true)
    if (modeHintTimerRef.current !== null) window.clearTimeout(modeHintTimerRef.current)
    modeHintTimerRef.current = window.setTimeout(() => {
      setShowHint(false)
      setHintText(null)
    }, 2600)
  }, [])

  // Keyboard shortcuts during active gravity: Escape resets; Z / 0 toggles zero gravity; R toggles reverse
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (physics.phase !== 'active') return
      const target = e.target as HTMLElement | null
      if (target && target.closest('input, textarea, select, [contenteditable="true"]')) return

      if (e.key === 'Escape') {
        setShowHint(false)
        setHintText(null)
        physics.resetGravity()
      } else if (e.key === 'z' || e.key === 'Z' || e.key === '0') {
        const next = physics.mode === 'zero' ? 'normal' : 'zero'
        physics.setGravityMode(next)
        flashModeHint(next)
      } else if (e.key === 'r' || e.key === 'R') {
        const next = physics.mode === 'reverse' ? 'normal' : 'reverse'
        physics.setGravityMode(next)
        flashModeHint(next)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [flashModeHint, physics])

  useEffect(() => {
    return () => {
      if (moodTimerRef.current !== null) window.clearTimeout(moodTimerRef.current)
      if (modeHintTimerRef.current !== null) window.clearTimeout(modeHintTimerRef.current)
    }
  }, [])

  const toggleGravity = useCallback(() => {
    if (physics.phase === 'active') {
      setShowHint(false)
      setHintText(null)
      physics.resetGravity()
    } else if (physics.phase === 'idle') {
      void physics.activateGravity()
    }
  }, [physics])

  const handleBackgroundDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    if (!isEmptyHeroTarget(e.target)) return
    window.getSelection()?.removeAllRanges()
    toggleGravity()
  }

  const handleBackgroundContextMenu = (e: React.MouseEvent<HTMLElement>) => {
    if (physics.phase !== 'active' || !isEmptyHeroTarget(e.target)) return
    e.preventDefault()
    const nextMode = physics.cycleGravityMode()
    flashModeHint(nextMode)
  }

  const handleBackgroundPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' || !isEmptyHeroTarget(e.target)) return
    const now = performance.now()
    const prev = lastTapRef.current
    if (prev && now - prev.time < 320 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 30) {
      lastTapRef.current = null
      toggleGravity()
    } else {
      lastTapRef.current = { time: now, x: e.clientX, y: e.clientY }
    }
  }

  const tapMascot = () => {
    onMoodChange('celebrate')
    setBubbleIdx((b) => b + 1)
    if (moodTimerRef.current !== null) window.clearTimeout(moodTimerRef.current)
    moodTimerRef.current = window.setTimeout(() => onMoodChange('greeting'), 1400)
  }

  const lines = t('landing.headline').split('\n')
  const idleClass = physics.phase === 'idle' ? 'hero-idle-bob' : ''
  const idleSlowClass = physics.phase === 'idle' ? 'hero-idle-bob-slow' : ''
  const L = LANGUAGE_OBJECTS

  interface CollageSlotDef {
    id: string
    tier: CollageTier
    preferredX?: number
    compactHidden?: boolean
    node: ReactNode
  }

  const allSlots: CollageSlotDef[] = useMemo(
    () => [
      {
        id: 'hero-lumo',
        tier: 'lumo',
        preferredX: 0.14,
        node: (
          <GravityObject
            id="hero-lumo"
            allowTap
            baseRotationDeg={-3}
            physics={{ shape: 'circle', restitution: 0.65, density: 0.0016, friction: 0.24 }}
            className={idleSlowClass}
          >
            <button
              type="button"
              className="hero-lumo-btn"
              aria-label={t('landing.mascot.label')}
              onClick={tapMascot}
              onPointerEnter={() => onMoodChange('speaking')}
              onPointerLeave={() => onMoodChange('greeting')}
            >
              <Mascot mood={mood} size={102} float={physics.phase === 'idle'} />
            </button>
          </GravityObject>
        ),
      },
      {
        id: 'hero-lumo-speech',
        tier: 'small',
        preferredX: 0.34,
        node: (
          <GravityObject
            id="hero-lumo-speech"
            baseRotationDeg={-2}
            physics={{ restitution: 0.62, density: 0.0011, chamferRadius: 18 }}
            className={idleClass}
          >
            <p className="hg-bubble tone-cream" role="status">
              {t(bubbles[bubbleIdx % bubbles.length])}
            </p>
          </GravityObject>
        ),
      },
      {
        id: L.hello.id,
        tier: 'anchor',
        preferredX: 0.56,
        node: <LanguageObject spec={L.hello} idleClass={idleClass} />,
      },
      {
        id: L.hindi.id,
        tier: 'anchor',
        preferredX: 0.87,
        node: <LanguageObject spec={L.hindi} idleClass={idleSlowClass} />,
      },
      {
        id: FLAG_TOKENS.in.id,
        tier: 'small',
        node: <FlagTokenObject spec={FLAG_TOKENS.in} idleClass={idleSlowClass} />,
      },
      {
        id: LETTER_TOKENS.latin.id,
        tier: 'small',
        node: <LetterTokenObject spec={LETTER_TOKENS.latin} idleClass={idleClass} />,
      },
      {
        id: L.hola.id,
        tier: 'medium',
        preferredX: 0.42,
        node: <LanguageObject spec={L.hola} idleClass={idleSlowClass} />,
      },
      {
        id: L.hallo.id,
        tier: 'medium',
        preferredX: 0.72,
        node: <LanguageObject spec={L.hallo} idleClass={idleClass} />,
      },
      {
        id: ORNAMENTS.star.id,
        tier: 'small',
        node: <OrnamentObject spec={ORNAMENTS.star} idleClass={idleSlowClass} />,
      },
      {
        id: FLAG_TOKENS.es.id,
        tier: 'small',
        compactHidden: true,
        node: <FlagTokenObject spec={FLAG_TOKENS.es} idleClass={idleSlowClass} />,
      },
      {
        id: L.kannada.id,
        tier: 'anchor',
        preferredX: 0.16,
        node: <LanguageObject spec={L.kannada} idleClass={idleSlowClass} />,
      },
      {
        id: L.bonjour.id,
        tier: 'anchor',
        preferredX: 0.52,
        node: <LanguageObject spec={L.bonjour} idleClass={idleClass} />,
      },
      {
        id: LETTER_TOKENS.hi.id,
        tier: 'small',
        node: <LetterTokenObject spec={LETTER_TOKENS.hi} idleClass={idleSlowClass} />,
      },
      {
        id: FLAG_TOKENS.jp.id,
        tier: 'small',
        node: <FlagTokenObject spec={FLAG_TOKENS.jp} idleClass={idleClass} />,
      },
      {
        id: HERO_BUBBLES.play.id,
        tier: 'small',
        preferredX: 0.36,
        node: <SpeechBubbleObject spec={HERO_BUBBLES.play} idleClass={idleClass} />,
      },
      {
        id: L.tamil.id,
        tier: 'medium-card',
        preferredX: 0.34,
        node: <LanguageObject spec={L.tamil} idleClass={idleClass} />,
      },
      {
        id: ORNAMENTS.compass.id,
        tier: 'small',
        node: <OrnamentObject spec={ORNAMENTS.compass} idleClass={idleSlowClass} />,
      },
      {
        id: LETTER_TOKENS.ja.id,
        tier: 'small',
        node: <LetterTokenObject spec={LETTER_TOKENS.ja} idleClass={idleSlowClass} />,
      },
      {
        id: L.chinese.id,
        tier: 'medium',
        preferredX: 0.86,
        node: <LanguageObject spec={L.chinese} idleClass={idleSlowClass} />,
      },
      {
        id: FLAG_TOKENS.fr.id,
        tier: 'small',
        node: <FlagTokenObject spec={FLAG_TOKENS.fr} idleClass={idleClass} />,
      },
      {
        id: L.japanese.id,
        tier: 'anchor',
        preferredX: 0.85,
        node: <LanguageObject spec={L.japanese} idleClass={idleSlowClass} />,
      },
      {
        id: L.arabic.id,
        tier: 'medium-card',
        preferredX: 0.18,
        node: <LanguageObject spec={L.arabic} idleClass={idleSlowClass} />,
      },
      {
        id: L.telugu.id,
        tier: 'medium-card',
        preferredX: 0.48,
        node: <LanguageObject spec={L.telugu} idleClass={idleClass} />,
      },
      {
        id: LETTER_TOKENS.ar.id,
        tier: 'small',
        compactHidden: true,
        node: <LetterTokenObject spec={LETTER_TOKENS.ar} idleClass={idleSlowClass} />,
      },
      {
        id: L.ciao.id,
        tier: 'medium',
        compactHidden: true,
        preferredX: 0.68,
        node: <LanguageObject spec={L.ciao} idleClass={idleSlowClass} />,
      },
      {
        id: ORNAMENTS.sparkle.id,
        tier: 'small',
        compactHidden: true,
        node: <OrnamentObject spec={ORNAMENTS.sparkle} idleClass={idleClass} />,
      },
      {
        id: L.korean.id,
        tier: 'medium-card',
        preferredX: 0.78,
        node: <LanguageObject spec={L.korean} idleClass={idleClass} />,
      },
      {
        id: FLAG_TOKENS.de.id,
        tier: 'small',
        compactHidden: true,
        node: <FlagTokenObject spec={FLAG_TOKENS.de} idleClass={idleClass} />,
      },
      {
        id: L.portuguese.id,
        tier: 'medium',
        compactHidden: true,
        preferredX: 0.22,
        node: <LanguageObject spec={L.portuguese} idleClass={idleSlowClass} />,
      },
      {
        id: L.russian.id,
        tier: 'medium',
        compactHidden: true,
        preferredX: 0.48,
        node: <LanguageObject spec={L.russian} idleClass={idleClass} />,
      },
      {
        id: HERO_BUBBLES.speak.id,
        tier: 'small',
        compactHidden: true,
        preferredX: 0.72,
        node: <SpeechBubbleObject spec={HERO_BUBBLES.speak} idleClass={idleSlowClass} />,
      },
      {
        id: FLAG_TOKENS.kr.id,
        tier: 'small',
        compactHidden: true,
        node: <FlagTokenObject spec={FLAG_TOKENS.kr} idleClass={idleSlowClass} />,
      },
      {
        id: ORNAMENTS.book.id,
        tier: 'small',
        compactHidden: true,
        node: <OrnamentObject spec={ORNAMENTS.book} idleClass={idleSlowClass} />,
      },
      {
        id: LETTER_TOKENS.ko.id,
        tier: 'small',
        compactHidden: true,
        node: <LetterTokenObject spec={LETTER_TOKENS.ko} idleClass={idleSlowClass} />,
      },
      {
        id: L.malayalam.id,
        tier: 'medium-card',
        compactHidden: true,
        preferredX: 0.2,
        node: <LanguageObject spec={L.malayalam} idleClass={idleClass} />,
      },
      {
        id: L.bengali.id,
        tier: 'medium',
        compactHidden: true,
        preferredX: 0.56,
        node: <LanguageObject spec={L.bengali} idleClass={idleSlowClass} />,
      },
      {
        id: FLAG_TOKENS.br.id,
        tier: 'small',
        compactHidden: true,
        node: <FlagTokenObject spec={FLAG_TOKENS.br} idleClass={idleSlowClass} />,
      },
      {
        id: L.punjabi.id,
        tier: 'medium',
        compactHidden: true,
        preferredX: 0.85,
        node: <LanguageObject spec={L.punjabi} idleClass={idleClass} />,
      },
      {
        id: LETTER_TOKENS.kn.id,
        tier: 'small',
        compactHidden: true,
        node: <LetterTokenObject spec={LETTER_TOKENS.kn} idleClass={idleClass} />,
      },
    ],
    // Keep callback/text values fresh while structural packing only depends on mode/viewport state
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [compact, physics.phase, mood, bubbleIdx, idleClass, idleSlowClass, t],
  )

  const visibleSlots = useMemo(
    () => (compact ? allSlots.filter((item) => !item.compactHidden) : allSlots),
    [allSlots, compact],
  )

  // Observe container resizes & font loading to keep deterministic 2D collage geometry accurate
  useEffect(() => {
    const playground = playgroundRef.current
    if (!playground || typeof window === 'undefined') return

    let lastWidth = Math.round(playground.clientWidth)
    const scheduleRepack = () => setRepackSeq((seq) => seq + 1)

    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver((entries) => {
        const w = Math.round(entries[0]?.contentRect.width ?? playground.clientWidth)
        if (Math.abs(w - lastWidth) >= 2) {
          lastWidth = w
          scheduleRepack()
        }
      })
      ro.observe(playground)
    }

    let cancelled = false
    if ('fonts' in document && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) scheduleRepack()
      })
    }

    return () => {
      cancelled = true
      ro?.disconnect()
    }
  }, [])

  // Deterministically pack measured slots in 2D space when idle (preserving positions during gravity/reset)
  useLayoutEffect(() => {
    if (physics.phase !== 'idle') return
    const playground = playgroundRef.current
    if (!playground) return

    const containerWidth = Math.floor(playground.clientWidth)
    if (containerWidth <= 40) return

    const gap = containerWidth >= 620 ? 15 : containerWidth >= 460 ? 12 : 10
    const inputs: CollagePackInput[] = []

    for (const slot of visibleSlots) {
      const slotEl = slotRefs.current.get(slot.id)
      const visualEl = slotEl?.querySelector('.g-item')
      if (!visualEl) continue
      const rect = visualEl.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) continue
      inputs.push({
        id: slot.id,
        width: Math.ceil(rect.width),
        height: Math.ceil(rect.height),
        tier: slot.tier,
        preferredX: slot.preferredX,
      })
    }

    if (inputs.length === 0) return
    setCollageLayout(packCollage(inputs, containerWidth, gap))
  }, [compact, physics.phase, repackSeq, visibleSlots])

  return (
    <GravityProvider physics={physics}>
      <section
        ref={physics.stageRef}
        id="hero"
        aria-labelledby="hero-h"
        className={`hero-gravity ${physics.phase === 'active' ? 'is-active' : ''} ${physics.physicsLayoutActive ? 'is-physics' : ''}`}
        onDoubleClick={handleBackgroundDoubleClick}
        onContextMenu={handleBackgroundContextMenu}
        onPointerUp={handleBackgroundPointerUp}
      >
        <Sparkles count={8} />

        <div className="container hero-gravity-inner">
          {/* Preserved left-side editorial block */}
          <div ref={physics.obstacleRef} className="hero-editorial">
            <span className="hero-kicker">
              <span className="hero-kicker-dot" aria-hidden />
              <span>{t('landing.eyebrow')}</span>
            </span>

            <h1 id="hero-h" className="hero-gravity-title">
              {lines.length >= 3 ? (
                <>
                  <span>{lines[0]}</span>
                  <span>{lines[1]}</span>
                  <span className="hero-title-accent">{lines.slice(2).join(' ')}</span>
                </>
              ) : (
                <span>{t('landing.headline')}</span>
              )}
            </h1>

            <p className="hero-gravity-sub">{t('landing.lead')}</p>

            <div className="hero-ctas">
              {cta}
              <a className="btn btn-soft btn-lg" href="#try">
                {t('landing.trySample')}
              </a>
            </div>

            <p className="hero-note">{t('landing.free')}</p>

            <button
              type="button"
              className="hero-kbd-toggle"
              onClick={toggleGravity}
            >
              {physics.phase === 'active' ? t('landing.hero.restore') : t('landing.hero.activate')}
            </button>
          </div>

          {/* Unified 2D staggered masonry typographic collage filling the entire hero greeting space */}
          <div
            ref={playgroundRef}
            className={`hero-playground ${collageLayout.height > 0 ? 'is-packed' : ''}`}
            style={collageLayout.height > 0 ? { height: `${collageLayout.height}px` } : undefined}
          >
            {visibleSlots.map((slot) => {
              const pos = collageLayout.positions[slot.id]
              return (
                <div
                  key={slot.id}
                  ref={(node) => setSlotRef(slot.id, node)}
                  className={`collage-slot ${pos ? 'is-placed' : ''}`}
                  style={pos ? { left: `${pos.cx}px`, top: `${pos.cy}px` } : undefined}
                >
                  {slot.node}
                </div>
              )
            })}
          </div>
        </div>

        <p className={`hero-hint ${showHint ? 'is-visible' : ''}`} aria-hidden="true">
          {hintText ?? t('landing.hero.hint')}
        </p>
      </section>
    </GravityProvider>
  )
}
