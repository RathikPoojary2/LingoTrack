export type GravityMode = 'normal' | 'zero' | 'reverse'

export type GravityPhase = 'idle' | 'active' | 'resetting'

export type GravityShape = 'rectangle' | 'circle'

export interface GravityBodyOptions {
  /** Collision shape used by Matter.js */
  shape?: GravityShape
  /** Bounciness between 0 and 1 */
  restitution?: number
  /** Surface friction between 0 and 1 */
  friction?: number
  /** Air resistance; higher slows objects faster */
  frictionAir?: number
  /** Density controls mass proportional to pixel area */
  density?: number
  /** Corner radius in pixels for chamfered rectangle collisions */
  chamferRadius?: number
  /** Initial subtle rotation in degrees (captured for seamless physics handoff & restore) */
  baseRotationDeg?: number
  /** Initial subtle velocity kick when gravity activates */
  initialKick?: { x: number; y: number; angular: number }
}

export interface PhysicsEngineConfig {
  defaultIntensity: number
  minIntensity: number
  maxIntensity: number
  baseGravityY: number
  normalFrictionAir: number
  zeroGravityFrictionAir: number
  wallThickness: number
  wallRestitution: number
  maxThrowVelocity: number
  shakeImpulseStrength: number
  resetDurationMs: number
  reducedMotionScale: number
}

export const DEFAULT_PHYSICS_CONFIG: PhysicsEngineConfig = {
  defaultIntensity: 1.0,
  minIntensity: 0.2,
  maxIntensity: 2.5,
  baseGravityY: 1.15,
  normalFrictionAir: 0.014,
  zeroGravityFrictionAir: 0.005,
  wallThickness: 240,
  wallRestitution: 0.54,
  maxThrowVelocity: 38,
  shakeImpulseStrength: 0.065,
  resetDurationMs: 650,
  reducedMotionScale: 0.45,
}

export type ToneClass =
  | 'tone-cream'
  | 'tone-navy'
  | 'tone-coral'
  | 'tone-mint'
  | 'tone-gold'
  | 'tone-aqua'
  | 'tone-violet'
  | 'tone-lavender'
  | 'tone-rose'
  | 'tone-sky'

export interface LanguageObjectSpec {
  id: string
  word: string
  language: string
  isoCode: string
  country: string
  fontClass?: string
  dir?: 'ltr' | 'rtl'
  tone: ToneClass
  variant: 'card-xl' | 'card-lg' | 'card-md' | 'pill-md' | 'pill'
  rot: number
  essential?: boolean
  physics?: GravityBodyOptions
}

export const LANGUAGE_OBJECTS: Record<string, LanguageObjectSpec> = {
  hello: {
    id: 'lang-hello',
    word: 'Hello',
    language: 'English',
    isoCode: 'EN',
    country: 'GB',
    tone: 'tone-cream',
    variant: 'card-xl',
    rot: -1,
    essential: true,
    physics: { restitution: 0.56, chamferRadius: 20, density: 0.0015 },
  },
  hindi: {
    id: 'lang-hindi',
    word: 'नमस्ते',
    language: 'Hindi',
    isoCode: 'HI',
    country: 'IN',
    tone: 'tone-coral',
    variant: 'card-lg',
    rot: 1,
    essential: true,
    physics: { restitution: 0.6, chamferRadius: 18, density: 0.0013 },
  },
  kannada: {
    id: 'lang-kannada',
    word: 'ನಮಸ್ಕಾರ',
    language: 'Kannada',
    isoCode: 'KN',
    country: 'IN',
    fontClass: 'font-kn',
    tone: 'tone-mint',
    variant: 'card-xl',
    rot: 0,
    essential: true,
    physics: { restitution: 0.6, chamferRadius: 20, density: 0.0014 },
  },
  tamil: {
    id: 'lang-tamil',
    word: 'வணக்கம்',
    language: 'Tamil',
    isoCode: 'TA',
    country: 'IN',
    fontClass: 'font-ta',
    tone: 'tone-navy',
    variant: 'card-md',
    rot: 0,
    essential: true,
    physics: { restitution: 0.56, chamferRadius: 16, density: 0.0012 },
  },
  telugu: {
    id: 'lang-telugu',
    word: 'నమస్కారం',
    language: 'Telugu',
    isoCode: 'TE',
    country: 'IN',
    fontClass: 'font-te',
    tone: 'tone-gold',
    variant: 'card-md',
    rot: -1,
    essential: true,
    physics: { restitution: 0.58, chamferRadius: 16, density: 0.0012 },
  },
  malayalam: {
    id: 'lang-malayalam',
    word: 'നമസ്കാരം',
    language: 'Malayalam',
    isoCode: 'ML',
    country: 'IN',
    fontClass: 'font-ml',
    tone: 'tone-aqua',
    variant: 'card-md',
    rot: 1,
    essential: false,
    physics: { restitution: 0.58, chamferRadius: 16, density: 0.0012 },
  },
  bengali: {
    id: 'lang-bengali',
    word: 'নমস্কার',
    language: 'Bengali',
    isoCode: 'BN',
    country: 'IN',
    fontClass: 'font-bn',
    tone: 'tone-rose',
    variant: 'pill-md',
    rot: -1,
    essential: false,
    physics: { restitution: 0.6, chamferRadius: 999, density: 0.0011 },
  },
  punjabi: {
    id: 'lang-punjabi',
    word: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ',
    language: 'Punjabi',
    isoCode: 'PA',
    country: 'IN',
    fontClass: 'font-pa',
    tone: 'tone-lavender',
    variant: 'pill-md',
    rot: 1,
    essential: false,
    physics: { restitution: 0.58, chamferRadius: 999, density: 0.0012 },
  },
  bonjour: {
    id: 'lang-bonjour',
    word: 'Bonjour',
    language: 'French',
    isoCode: 'FR',
    country: 'FR',
    tone: 'tone-violet',
    variant: 'card-lg',
    rot: 0,
    essential: true,
    physics: { restitution: 0.6, chamferRadius: 18, density: 0.0013 },
  },
  hola: {
    id: 'lang-hola',
    word: 'Hola',
    language: 'Spanish',
    isoCode: 'ES',
    country: 'ES',
    tone: 'tone-gold',
    variant: 'pill',
    rot: -1,
    essential: true,
    physics: { restitution: 0.66, chamferRadius: 999, density: 0.001 },
  },
  hallo: {
    id: 'lang-hallo',
    word: 'Hallo',
    language: 'German',
    isoCode: 'DE',
    country: 'DE',
    tone: 'tone-navy',
    variant: 'pill',
    rot: 1,
    essential: true,
    physics: { restitution: 0.54, chamferRadius: 999, density: 0.0011 },
  },
  ciao: {
    id: 'lang-ciao',
    word: 'Ciao',
    language: 'Italian',
    isoCode: 'IT',
    country: 'IT',
    tone: 'tone-mint',
    variant: 'pill',
    rot: -1,
    essential: false,
    physics: { restitution: 0.64, chamferRadius: 999, density: 0.001 },
  },
  japanese: {
    id: 'lang-japanese',
    word: 'こんにちは',
    language: 'Japanese',
    isoCode: 'JA',
    country: 'JP',
    fontClass: 'font-ja',
    tone: 'tone-cream',
    variant: 'card-lg',
    rot: 1,
    essential: true,
    physics: { restitution: 0.58, chamferRadius: 18, density: 0.0014 },
  },
  korean: {
    id: 'lang-korean',
    word: '안녕하세요',
    language: 'Korean',
    isoCode: 'KO',
    country: 'KR',
    fontClass: 'font-ko',
    tone: 'tone-sky',
    variant: 'card-md',
    rot: 0,
    essential: true,
    physics: { restitution: 0.6, chamferRadius: 16, density: 0.0012 },
  },
  chinese: {
    id: 'lang-chinese',
    word: '你好',
    language: 'Chinese',
    isoCode: 'ZH',
    country: 'CN',
    fontClass: 'font-zh',
    tone: 'tone-coral',
    variant: 'pill-md',
    rot: 1,
    essential: true,
    physics: { restitution: 0.64, chamferRadius: 999, density: 0.0011 },
  },
  portuguese: {
    id: 'lang-portuguese',
    word: 'Olá',
    language: 'Portuguese',
    isoCode: 'PT',
    country: 'BR',
    tone: 'tone-aqua',
    variant: 'pill',
    rot: 0,
    essential: false,
    physics: { restitution: 0.64, chamferRadius: 999, density: 0.001 },
  },
  arabic: {
    id: 'lang-arabic',
    word: 'مرحبًا',
    language: 'Arabic',
    isoCode: 'AR',
    country: 'SA',
    fontClass: 'font-ar',
    dir: 'rtl',
    tone: 'tone-navy',
    variant: 'card-md',
    rot: -1,
    essential: true,
    physics: { restitution: 0.58, chamferRadius: 16, density: 0.0013 },
  },
  russian: {
    id: 'lang-russian',
    word: 'Привет',
    language: 'Russian',
    isoCode: 'RU',
    country: 'RU',
    fontClass: 'font-ru',
    tone: 'tone-lavender',
    variant: 'pill-md',
    rot: 0,
    essential: false,
    physics: { restitution: 0.6, chamferRadius: 999, density: 0.0012 },
  },
}

export interface FlagBadgeSpec {
  id: string
  country: string
  label: string
  rot: number
  essential?: boolean
}

export const FLAG_TOKENS: Record<string, FlagBadgeSpec> = {
  in: { id: 'flag-in', country: 'IN', label: 'IN', rot: -3, essential: true },
  jp: { id: 'flag-jp', country: 'JP', label: 'JP', rot: 3, essential: true },
  fr: { id: 'flag-fr', country: 'FR', label: 'FR', rot: -2, essential: true },
  de: { id: 'flag-de', country: 'DE', label: 'DE', rot: 3, essential: false },
  es: { id: 'flag-es', country: 'ES', label: 'ES', rot: -3, essential: false },
  kr: { id: 'flag-kr', country: 'KR', label: 'KR', rot: 2, essential: false },
  br: { id: 'flag-br', country: 'BR', label: 'BR', rot: -2, essential: false },
}

export interface LetterTokenSpec {
  id: string
  glyph: string
  tone: ToneClass
  fontClass?: string
  round?: boolean
  rot: number
  essential?: boolean
}

export const LETTER_TOKENS: Record<string, LetterTokenSpec> = {
  latin: { id: 'letter-latin', glyph: 'Aa', tone: 'tone-cream', round: true, rot: 2, essential: true },
  hi: { id: 'letter-hi', glyph: 'अ', tone: 'tone-coral', round: true, rot: -3, essential: true },
  ja: { id: 'letter-ja', glyph: 'あ', tone: 'tone-aqua', fontClass: 'font-ja', round: true, rot: 2, essential: true },
  ko: { id: 'letter-ko', glyph: '가', tone: 'tone-gold', fontClass: 'font-ko', round: true, rot: -2, essential: false },
  ar: { id: 'letter-ar', glyph: 'ع', tone: 'tone-navy', fontClass: 'font-ar', round: true, rot: 3, essential: false },
  kn: { id: 'letter-kn', glyph: 'ಕ', tone: 'tone-mint', fontClass: 'font-kn', round: true, rot: -2, essential: false },
}

export interface SpeechBubbleSpec {
  id: string
  text: string
  tone: ToneClass
  align?: 'left' | 'right'
  rot: number
  essential?: boolean
}

export const HERO_BUBBLES: Record<string, SpeechBubbleSpec> = {
  play: { id: 'bubble-play', text: 'Grab & toss any word!', tone: 'tone-cream', align: 'left', rot: 1, essential: true },
  speak: { id: 'bubble-speak', text: 'Speak like a local', tone: 'tone-gold', align: 'right', rot: -1, essential: false },
}

export function detectCompactViewport(): boolean {
  if (typeof window === 'undefined') return false
  return window.innerWidth < 720
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
