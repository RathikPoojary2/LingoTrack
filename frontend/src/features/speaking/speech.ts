import { SpeechRecognition } from '@capacitor-community/speech-recognition'
import { isNativePlatform } from '../../config'

/** Browser & native speech: text-to-speech for the tutor and speech recognition for the learner. Nothing here fabricates a result. */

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

export type RecognitionIssue = 'denied' | 'missing' | 'network' | 'silence' | 'interrupted' | 'unsupported' | 'other'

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

export async function isNativeSpeechAvailable(): Promise<boolean> {
  if (!isNativePlatform()) return false
  try {
    const res = await SpeechRecognition.available()
    return !!res.available
  } catch {
    return false
  }
}

const ISSUES: Record<string, RecognitionIssue> = {
  'not-allowed': 'denied',
  'service-not-allowed': 'denied',
  'audio-capture': 'missing',
  network: 'network',
  'no-speech': 'silence',
  aborted: 'interrupted',
}

function extractNativeSpeechErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message
    if (typeof msg === 'string') return msg
  }
  return String(err ?? '')
}

export function classifyNativeSpeechError(err: unknown): RecognitionIssue {
  const msg = extractNativeSpeechErrorMessage(err)
  if (/permission|denied|not authorized|insufficient permissions|missing permission/i.test(msg)) return 'denied'
  if (/no match|didn't catch|didn't understand|speech timeout|no speech|silence/i.test(msg)) return 'silence'
  if (/network|connection|internet|error from server/i.test(msg)) return 'network'
  if (/unsupported|language.*not.*support|locale.*not.*support/i.test(msg)) return 'unsupported'
  if (/not available|unavailable|busy|audio|microphone/i.test(msg)) return 'missing'
  return 'other'
}

const STOP_SETTLE_TIMEOUT_MS = 3000

/** Native Android speech recognizer backed by android.speech.SpeechRecognizer (free system speech engine). */
export function createNativeRecognizer(lang: string, h: RecognizerHandlers): Recognizer {
  let sessionSeq = 0
  let activeSession = 0
  let stopping = false
  let stopTimer: ReturnType<typeof setTimeout> | null = null
  const handles: { remove: () => Promise<void> }[] = []

  const clearStopTimer = () => {
    if (stopTimer !== null) {
      clearTimeout(stopTimer)
      stopTimer = null
    }
  }

  const clearListeners = () => {
    while (handles.length > 0) {
      const handle = handles.pop()
      void handle?.remove().catch(() => {})
    }
  }

  const finishSession = (mySession: number, callback: () => void) => {
    if (mySession !== sessionSeq || activeSession !== mySession) return
    activeSession = 0
    stopping = false
    clearStopTimer()
    clearListeners()
    callback()
  }

  return {
    start: () => {
      const hadActiveSession = activeSession !== 0
      sessionSeq += 1
      const mySession = sessionSeq
      activeSession = mySession
      stopping = false
      clearStopTimer()
      clearListeners()

      void (async () => {
        try {
          if (hadActiveSession) {
            await SpeechRecognition.stop().catch(() => {})
            if (mySession !== sessionSeq) return
          }

          const stateHandle = await SpeechRecognition.addListener('listeningState', (data) => {
            if (mySession !== sessionSeq) return
            // Android emits onEndOfSpeech ('stopped') before onResults delivers the transcript;
            // wait for SpeechRecognition.start() to resolve or reject before settling the session.
            void data
          })
          if (mySession !== sessionSeq) {
            void stateHandle.remove().catch(() => {})
            return
          }
          handles.push(stateHandle)

          if (stopping) {
            finishSession(mySession, () => h.onEnd())
            return
          }

          const res = await SpeechRecognition.start({
            language: toLocale(lang),
            maxResults: 3,
            partialResults: false,
            popup: false,
          })
          if (mySession !== sessionSeq) return
          const match = (res?.matches?.[0] ?? '').trim()
          finishSession(mySession, () => {
            if (match) h.onResult(match, true)
            else h.onEnd()
          })
        } catch (err) {
          finishSession(mySession, () => {
            h.onError(classifyNativeSpeechError(err))
          })
        }
      })()
    },
    stop: () => {
      if (activeSession === 0 || stopping) return
      const mySession = activeSession
      stopping = true
      clearStopTimer()
      stopTimer = setTimeout(() => {
        finishSession(mySession, () => h.onEnd())
      }, STOP_SETTLE_TIMEOUT_MS)
      void SpeechRecognition.stop().catch(() => {})
    },
    abort: () => {
      const wasActive = activeSession !== 0
      sessionSeq += 1
      activeSession = 0
      stopping = false
      clearStopTimer()
      clearListeners()
      if (wasActive) {
        void SpeechRecognition.stop().catch(() => {})
      }
    },
  }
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
