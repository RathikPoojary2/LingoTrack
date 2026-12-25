import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { ArrowRight, Mic, RotateCcw, Square, Volume2 } from 'lucide-react'
import { isNativePlatform } from '../../config'
import { useI18n } from '../../i18n/i18n'
import { ensureMicrophonePermission, openAppSettings } from '../../platform/audioPermissions'
import { subscribeAppVisibility } from '../../platform/nativeLifecycle'
import { Mascot, type MascotMood } from '../../ui/Mascot'
import { Waveform } from '../../ui/Waveform'
import { useReducedMotion } from '../../ui/primitives'
import { evaluatePhrase, type Evaluation } from './phrase'
import {
  createNativeRecognizer,
  createRecognizer,
  isNativeSpeechAvailable,
  recognitionSupported,
  speakAloud,
  stopSpeaking,
  ttsSupported,
  type RecognitionIssue,
  type Recognizer,
} from './speech'

export interface DrillPhrase {
  text: string
  meaning: string | null
  meaningIsFallback: boolean
}

/** Everything the drill needs from the browser, injectable so tests can drive it without a microphone. */
export interface DrillDeps {
  createRecognizer: typeof createRecognizer
  recognitionSupported: () => boolean
  speak: typeof speakAloud
  ttsSupported: () => boolean
  getMic: () => Promise<MediaStream>
}

const realDeps: DrillDeps = {
  createRecognizer,
  recognitionSupported,
  speak: speakAloud,
  ttsSupported,
  getMic: () => navigator.mediaDevices.getUserMedia({ audio: true }),
}

type Phase = 'ready' | 'starting' | 'listening' | 'result'

const LISTEN_TIMEOUT_MS = 9000

/**
 * "Say it" drill. The tutor (Lumo) says a phrase with the device voice, the learner presses Speak (the microphone starts only
 * then), a waveform shows while listening, and the browser's (or native Android's) speech recognition reports what it actually
 * heard. We compare that text with the phrase for feedback. Where recognition does not exist, the learner gets an honest self-check.
 */
export function SpeakDrill({
  phrases,
  lang,
  onDone,
  deps = realDeps,
  initialIndex = 0,
  onIndexChange,
}: {
  phrases: DrillPhrase[]
  lang: string
  onDone: () => void
  deps?: DrillDeps
  initialIndex?: number
  onIndexChange?: (index: number) => void
}) {
  const { t } = useI18n()
  const reduce = useReducedMotion()
  const [index, setIndex] = useState(() => Math.max(0, Math.min(initialIndex, Math.max(0, phrases.length - 1))))
  const [phase, setPhase] = useState<Phase>('ready')
  const [tutorTalking, setTutorTalking] = useState(false)
  const [heard, setHeard] = useState('')
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null)
  const [issue, setIssue] = useState<RecognitionIssue | 'unsupported' | 'permanent' | null>(null)
  const [selfChecked, setSelfChecked] = useState(false)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [nativeSpeechOk, setNativeSpeechOk] = useState<boolean | null>(null)
  const rec = useRef<Recognizer | null>(null)
  const heardRef = useRef('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const finished = useRef(false)
  const nextLock = useRef(false)

  const usingRealDeps = deps === realDeps
  const native = isNativePlatform() && usingRealDeps
  const phrase = phrases[index]
  const last = index === phrases.length - 1
  const canRecognise = native ? nativeSpeechOk === true : deps.recognitionSupported()

  const releaseMic = useCallback((s: MediaStream | null) => s?.getTracks().forEach((track) => track.stop()), [])

  const cleanup = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    rec.current?.abort()
    rec.current = null
    stopSpeaking()
    setStream((s) => {
      releaseMic(s)
      return null
    })
  }, [releaseMic])

  useEffect(() => cleanup, [cleanup])

  useEffect(() => {
    if (!native) return
    let active = true
    void isNativeSpeechAvailable().then((ok) => {
      if (active) setNativeSpeechOk(ok)
    })
    return () => {
      active = false
    }
  }, [native])

  useEffect(() => {
    const onHidden = () => {
      if (document.hidden && (phase === 'starting' || phase === 'listening')) {
        cleanup()
        setPhase('ready')
      }
    }
    document.addEventListener('visibilitychange', onHidden)
    const unsubscribe = isNativePlatform()
      ? subscribeAppVisibility((isActive) => {
          if (!isActive && (phase === 'starting' || phase === 'listening')) {
            cleanup()
            setPhase('ready')
          }
        })
      : null
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      unsubscribe?.()
    }
  }, [cleanup, phase])

  const tutor = useCallback(() => {
    if (!phrase) return
    const ok = deps.speak(phrase.text, lang, { start: () => setTutorTalking(true), end: () => setTutorTalking(false) })
    if (!ok) setTutorTalking(false)
  }, [deps, lang, phrase])

  // Each new phrase: reset the state and let the tutor say it (the lesson step itself was started by a click).
  useEffect(() => {
    nextLock.current = false
    setPhase('ready')
    setHeard('')
    heardRef.current = ''
    setEvaluation(null)
    setIssue(null)
    setSelfChecked(false)
    finished.current = false
    tutor()
    return () => stopSpeaking()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])

  const finish = useCallback(
    (text: string) => {
      if (finished.current) return
      finished.current = true
      if (timer.current) clearTimeout(timer.current)
      rec.current?.stop()
      setStream((s) => {
        releaseMic(s)
        return null
      })
      const ev = evaluatePhrase(phrase.text, text)
      setHeard(text)
      setEvaluation(ev)
      setIssue(ev.verdict === 'silence' ? 'silence' : null)
      setPhase('result')
    },
    [phrase, releaseMic],
  )

  const speak = async () => {
    let recognizedSupported = canRecognise
    if (native && nativeSpeechOk === null) {
      recognizedSupported = await isNativeSpeechAvailable()
      setNativeSpeechOk(recognizedSupported)
    }
    if (!recognizedSupported) {
      setIssue('unsupported')
      return
    }
    stopSpeaking()
    setTutorTalking(false)
    setIssue(null)
    setPhase('starting')

    if (native) {
      const perm = await ensureMicrophonePermission()
      if (perm === 'permanently-denied') {
        setIssue('permanent')
        setPhase('ready')
        return
      }
      if (perm !== 'granted') {
        setIssue('denied')
        setPhase('ready')
        return
      }
    }

    let mic: MediaStream | null = null
    if (!native) {
      try {
        mic = await deps.getMic() // permission is asked here on web, only after the learner pressed Speak
      } catch (err) {
        const name = (err as { name?: string })?.name
        setIssue(name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : 'denied')
        setPhase('ready')
        return
      }
      setStream(mic)
    }

    heardRef.current = ''
    finished.current = false
    const handlers = {
      onResult: (text: string, final: boolean) => {
        heardRef.current = text
        setHeard(text)
        if (final) finish(text)
      },
      onEnd: () => {
        if (!finished.current) finish(heardRef.current)
      },
      onError: (kind: RecognitionIssue) => {
        if (finished.current) return
        if (kind === 'silence') return finish('')
        finished.current = true
        if (timer.current) clearTimeout(timer.current)
        releaseMic(mic)
        setStream(null)
        setIssue(kind)
        setPhase('ready')
      },
    }

    const r = native ? createNativeRecognizer(lang, handlers) : deps.createRecognizer(lang, handlers)
    if (!r) {
      releaseMic(mic)
      setStream(null)
      setIssue('unsupported')
      setPhase('ready')
      return
    }
    rec.current = r
    try {
      r.start()
      setPhase('listening')
      timer.current = setTimeout(() => finish(heardRef.current), LISTEN_TIMEOUT_MS)
    } catch {
      releaseMic(mic)
      setStream(null)
      setIssue('interrupted')
      setPhase('ready')
    }
  }

  const stop = () => {
    rec.current?.stop()
    // onEnd / final result delivers the transcript; if the engine stays silent, finish with what we have.
    setTimeout(() => finish(heardRef.current), 600)
  }

  const next = () => {
    if (nextLock.current) return
    nextLock.current = true
    cleanup()
    if (last) onDone()
    else {
      const nextIdx = index + 1
      setIndex(nextIdx)
      onIndexChange?.(nextIdx)
    }
  }

  const mood: MascotMood = tutorTalking ? 'speaking' : phase === 'listening' || phase === 'starting' ? 'listening' : phase === 'result' && evaluation ? (evaluation.verdict === 'match' ? 'correct' : evaluation.verdict === 'silence' ? 'thinking' : 'incorrect') : 'idle'
  const verdictText =
    evaluation?.verdict === 'match' ? t('drill.great') : evaluation?.verdict === 'close' ? t('drill.close') : evaluation?.verdict === 'different' ? t('drill.again') : ''
  const issueText: Record<string, string> = {
    denied: t('drill.micDenied'),
    permanent: t('speak.err.mic.permanent'),
    missing: t('drill.micMissing'),
    network: t('drill.network'),
    interrupted: t('drill.interrupted'),
    other: t('drill.interrupted'),
    silence: t('drill.heardNothing'),
    unsupported: t('drill.noRecognition'),
  }

  return (
    <section className="drill" aria-label={t('drill.title')}>
      <p className="muted small">{t('drill.practiceOnly')}</p>
      <div className="drill-stage panel">
        <div className="drill-tutor">
          <Mascot mood={mood} size={132} float={phase === 'ready' && !tutorTalking} />
          <motion.div key={index} className="speech drill-bubble" initial={reduce ? false : { opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}>
            <span className="eyebrow">{t('drill.phrase', { n: index + 1, total: phrases.length })}</span>
            <p className="drill-phrase" lang={lang}>{phrase.text}</p>
            {phrase.meaning && (
              <p className="drill-meaning">
                <strong>{t('drill.meaning')}:</strong> {phrase.meaning}
                {phrase.meaningIsFallback && <span className="chip chip-sky" title={t('lesson.fallbackMeaning.title')}>{t('lesson.fallbackMeaning')}</span>}
              </p>
            )}
          </motion.div>
        </div>

        <Waveform stream={stream} active={phase === 'listening'} reduced={reduce ?? false} />
        <p className="drill-status" role="status" aria-live="polite">
          {phase === 'listening' && t('drill.listening')}
          {phase === 'starting' && t('common.loading')}
          {phase === 'ready' && !deps.ttsSupported() && t('drill.noTts')}
        </p>

        {issue && (
          <div className="notice notice-warn" role="alert">
            <span>{issueText[issue]}</span>
            {issue === 'permanent' && isNativePlatform() && (
              <button type="button" className="btn btn-sm btn-soft" onClick={() => void openAppSettings()}>
                {t('speak.err.mic.openSettings')}
              </button>
            )}
          </div>
        )}

        {phase === 'result' && evaluation && evaluation.verdict !== 'silence' && (
          <div className={`drill-result is-${evaluation.verdict}`} role="status">
            <p className="small muted">{t('drill.recognizedBy')}</p>
            <p><strong>{t('drill.heard')}:</strong> <span lang={lang} className="drill-heard">"{heard}"</span></p>
            <p><strong>{verdictText}</strong> <span className="chip">{t('drill.score', { percent: evaluation.percent })}</span></p>
            {evaluation.verdict !== 'match' && (
              <>
                <p><strong>{t('drill.expected')}:</strong> <span lang={lang}>{phrase.text}</span></p>
                {evaluation.missing.length > 0 && <p className="small">{t('drill.missing', { words: evaluation.missing.join(', ') })}</p>}
              </>
            )}
          </div>
        )}
        {selfChecked && <p className="chip">{t('drill.unchecked')}</p>}

        {issue === 'unsupported' && !selfChecked && (
          <button type="button" className="btn btn-teal" onClick={() => { setSelfChecked(true); setPhase('result'); setEvaluation(null); setIssue(null) }}>
            {t('drill.saidIt')}
          </button>
        )}

        <div className="drill-actions">
          <button type="button" className="icon-btn" onClick={tutor} aria-label={t('drill.listen')} title={t('drill.listen')}>
            <Volume2 size={22} aria-hidden />
          </button>
          {phase === 'listening' ? (
            <button type="button" className="btn btn-danger btn-lg" onClick={stop}>
              <Square size={18} aria-hidden /> {t('drill.stop')}
            </button>
          ) : phase === 'result' ? (
            <>
              <button type="button" className="btn btn-soft" onClick={() => { setPhase('ready'); setEvaluation(null); setHeard(''); setIssue(null); setSelfChecked(false) }}>
                <RotateCcw size={18} aria-hidden /> {t('drill.tryAgain')}
              </button>
              <button type="button" className="btn btn-go" onClick={next}>
                {last ? t('drill.finish') : t('drill.continue')} <ArrowRight size={18} aria-hidden />
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-go btn-lg" disabled={phase === 'starting'} onClick={() => void speak()}>
              <Mic size={22} aria-hidden /> {t('drill.speak')}
            </button>
          )}
        </div>
      </div>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => { cleanup(); onDone() }}>{t('drill.skip')}</button>
    </section>
  )
}
