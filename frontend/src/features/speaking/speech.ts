/** Browser speech: text-to-speech for the tutor and speech recognition for the learner. Nothing here fabricates a result. */

const LOCALES: Record<string, string> = { de: 'de-DE', en: 'en-US', hi: 'hi-IN', es: 'es-ES', fr: 'fr-FR', it: 'it-IT', ja: 'ja-JP', kn: 'kn-IN', ta: 'ta-IN', te: 'te-IN' }
export const toLocale = (code: string) => LOCALES[code] ?? code

export function ttsSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

/** Reads text aloud with the device voice. Returns false when the device cannot speak. */
export function speakAloud(text: string, lang: string, on: { start?: () => void; end?: () => void } = {}): boolean {
  if (!ttsSupported()) return false
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = toLocale(lang)
  u.rate = 0.85
  u.onstart = () => on.start?.()
  u.onend = () => on.end?.()
  u.onerror = () => on.end?.()
  window.speechSynthesis.speak(u)
  return true
}

export function stopSpeaking() {
  if (ttsSupported()) window.speechSynthesis.cancel()
}

export type RecognitionIssue = 'denied' | 'missing' | 'network' | 'silence' | 'interrupted' | 'other'

export interface Recognizer {
  start: () => void
  stop: () => void
  abort: () => void
}

export interface RecognizerHandlers {
  /** Called with the best transcript so far; `final` once the engine is sure. */
  onResult: (text: string, final: boolean) => void
  onEnd: () => void
  onError: (issue: RecognitionIssue) => void
}

interface RecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>
  resultIndex: number
}
interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  start: () => void
  stop: () => void
  abort: () => void
  onresult: ((e: RecognitionEventLike) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}
type Ctor = new () => SpeechRecognitionLike

function ctor(): Ctor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export const recognitionSupported = () => ctor() !== null

const ISSUES: Record<string, RecognitionIssue> = {
  'not-allowed': 'denied',
  'service-not-allowed': 'denied',
  'audio-capture': 'missing',
  network: 'network',
  'no-speech': 'silence',
  aborted: 'interrupted',
}

/** Creates a one-shot recogniser for `lang`, or null when the browser has no speech recognition. */
export function createRecognizer(lang: string, h: RecognizerHandlers): Recognizer | null {
  const C = ctor()
  if (!C) return null
  const r = new C()
  r.lang = toLocale(lang)
  r.interimResults = true
  r.continuous = false
  r.maxAlternatives = 3
  r.onresult = (e) => {
    let text = ''
    let final = false
    for (let i = e.resultIndex; i < e.results.length; i++) {
      text += e.results[i][0].transcript
      if (e.results[i].isFinal) final = true
    }
    h.onResult(text.trim(), final)
  }
  r.onerror = (e) => h.onError(ISSUES[e.error] ?? 'other')
  r.onend = () => h.onEnd()
  return { start: () => r.start(), stop: () => r.stop(), abort: () => r.abort() }
}
