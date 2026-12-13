import { BookOpen, Compass, Sparkles as SparkleIcon, Star } from 'lucide-react'
import { Flag } from '../../../ui/flags'
import { GravityObject } from './GravityObject'
import type { FlagBadgeSpec, LanguageObjectSpec, LetterTokenSpec, SpeechBubbleSpec, ToneClass } from './gravityConfig'

export function LanguageObject({ spec, idleClass = '' }: { spec: LanguageObjectSpec; idleClass?: string }) {
  if (spec.variant === 'card-xl' || spec.variant === 'card-lg' || spec.variant === 'card-md') {
    const sizeClass = spec.variant === 'card-xl' ? 'is-xl' : spec.variant === 'card-lg' ? 'is-lg' : 'is-md'
    const flagH = spec.variant === 'card-xl' ? 15 : spec.variant === 'card-lg' ? 14 : 12
    return (
      <GravityObject id={spec.id} physics={spec.physics} baseRotationDeg={spec.rot} className={idleClass}>
        <div dir={spec.dir ?? 'ltr'} className={`hg-card ${sizeClass} ${spec.tone}`}>
          <div className="hg-card-head" dir="ltr">
            <span className="hg-card-flag">
              <Flag country={spec.country} height={flagH} />
              <span>{spec.isoCode}</span>
            </span>
          </div>
          <div className={`hg-card-word ${spec.fontClass ?? ''}`}>{spec.word}</div>
          <div className="hg-card-lang" dir="ltr">{spec.language}</div>
        </div>
      </GravityObject>
    )
  }

  const isMedPill = spec.variant === 'pill-md'
  return (
    <GravityObject id={spec.id} physics={spec.physics} baseRotationDeg={spec.rot} className={idleClass}>
      <div dir={spec.dir ?? 'ltr'} className={`hg-pill ${isMedPill ? 'is-md' : ''} ${spec.tone}`}>
        <span dir="ltr" className="hg-pill-flag">
          <Flag country={spec.country} height={isMedPill ? 15 : 13} />
        </span>
        <span className={`hg-pill-word ${spec.fontClass ?? ''}`}>{spec.word}</span>
        <span className="hg-pill-code" dir="ltr">{spec.isoCode}</span>
      </div>
    </GravityObject>
  )
}

export function FlagTokenObject({ spec, idleClass = '' }: { spec: FlagBadgeSpec; idleClass?: string }) {
  return (
    <GravityObject
      id={spec.id}
      baseRotationDeg={spec.rot}
      physics={{ shape: 'circle', restitution: 0.72, density: 0.0011, friction: 0.2 }}
      className={idleClass}
    >
      <div className="hg-flag-token" title={spec.label}>
        <Flag country={spec.country} height={15} />
        <span>{spec.label}</span>
      </div>
    </GravityObject>
  )
}

export function LetterTokenObject({ spec, idleClass = '' }: { spec: LetterTokenSpec; idleClass?: string }) {
  return (
    <GravityObject
      id={spec.id}
      baseRotationDeg={spec.rot}
      physics={{
        shape: spec.round ? 'circle' : 'rectangle',
        restitution: 0.7,
        density: 0.001,
        chamferRadius: spec.round ? undefined : 13,
      }}
      className={idleClass}
    >
      <div className={`hg-letter ${spec.tone} ${spec.round ? 'is-round' : ''} ${spec.fontClass ?? ''}`}>
        {spec.glyph}
      </div>
    </GravityObject>
  )
}

export function SpeechBubbleObject({ spec, idleClass = '' }: { spec: SpeechBubbleSpec; idleClass?: string }) {
  return (
    <GravityObject
      id={spec.id}
      baseRotationDeg={spec.rot}
      physics={{ restitution: 0.62, density: 0.0011, chamferRadius: 18 }}
      className={idleClass}
    >
      <div className={`hg-bubble ${spec.tone} ${spec.align === 'right' ? 'is-right' : ''}`}>
        <SparkleIcon size={13} aria-hidden />
        <span>{spec.text}</span>
      </div>
    </GravityObject>
  )
}

export interface OrnamentSpec {
  id: string
  tone: ToneClass
  icon: typeof Star
  rot: number
}

export const ORNAMENTS: Record<string, OrnamentSpec> = {
  star: { id: 'ornament-star', tone: 'tone-gold', icon: Star, rot: -8 },
  compass: { id: 'ornament-compass', tone: 'tone-aqua', icon: Compass, rot: 6 },
  book: { id: 'ornament-book', tone: 'tone-lavender', icon: BookOpen, rot: -5 },
  sparkle: { id: 'ornament-sparkle', tone: 'tone-coral', icon: SparkleIcon, rot: 7 },
}

export function OrnamentObject({ spec, idleClass = '' }: { spec: OrnamentSpec; idleClass?: string }) {
  const Icon = spec.icon
  return (
    <GravityObject
      id={spec.id}
      baseRotationDeg={spec.rot}
      physics={{ shape: 'circle', restitution: 0.76, density: 0.001, friction: 0.18 }}
      className={idleClass}
    >
      <span className={`hg-ornament ${spec.tone}`} aria-hidden>
        <Icon size={18} strokeWidth={2.2} />
      </span>
    </GravityObject>
  )
}
