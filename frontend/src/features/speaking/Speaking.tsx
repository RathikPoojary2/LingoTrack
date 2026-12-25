import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Gauge, Languages as TranslateIcon, Lightbulb, Map as MapIcon, MessageCircleQuestion, MessageSquareText, Mic, MicOff, Pause, Play, RefreshCw, Repeat, Sparkles, Square, Volume2, VolumeX } from 'lucide-react'
import { LanguageFlag } from '../../ui/flags'
import { learn, settings as settingsApi, speaking } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import type { SpeakingCharacter, SpeakingLanguage, SpeakingNextActivity, SpeakingOptions, SpeakingQuest } from '../../api/types'
import { isNativePlatform } from '../../config'
import { useI18n, type MessageKey } from '../../i18n/i18n'
import { checkMicrophonePermission, ensureMicrophonePermission, openAppSettings } from '../../platform/audioPermissions'
import {
  registerActiveSessionGuard,
  registerBackInterceptor,
  registerBackOverlay,
  subscribeAppVisibility,
} from '../../platform/nativeLifecycle'
import { Mascot, type MascotMood } from '../../ui/Mascot'
import { ErrorState, LoadingBlock, useReducedMotion } from '../../ui/primitives'
import { Waveform } from '../../ui/Waveform'
import { Guard } from '../../ui/three/Showcase3D'
import { useRenderer } from '../../ui/three/graphics'
import { LiveSession, type LiveErrorKind, type LiveStatus, type Speaker } from './liveSession'
import { GREETING, LanguageCards, LanguageSummary, type Choice } from './LanguageCards'
import { createClientSessionId, submitJournalOnce } from './journalStore'
import { formatDuration, SpeakSummary, toTurns } from './SpeakSummary'
import { AdventureMap, AreaNav, AREAS, CharacterCollection, CharacterPicker, ChosenCharacter, QuestBoard, type Area } from './Adventure'
import { type AvatarState } from './CharacterAvatar'
import { CharacterPortrait } from './CharacterPortrait'
import { Journal } from './Journal'
import { speakAloud } from './speech'

const AdventureScene = lazy(() => import('./AdventureScene'))

interface Line {
  speaker: Speaker
  text: string
  done: boolean
}

type Step = 0 | 1 | 2 | 3 | 4
type Phase = 'stage' | 'summary'

/** mm:ss of the conversation so far. `base` is the time already banked; while `running` it keeps counting from `since`. */
function CallTimer({ base, since, running, label }: { base: number; since: number | null; running: boolean; label: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [running])
  const total = Math.max(0, Math.floor(base + (running && since ? Math.max(0, (now - since) / 1000) : 0)))
  return <p className="ad-call-timer" role="timer" aria-label={label}>{formatDuration(total)}</p>
}

/** Picks the learner's café / conversation unit (only if the server has opened it) to suggest real phrases from. */
function useTryPhrases(enabled: boolean) {
  const courses = useQuery({ queryKey: ['courses'], queryFn: learn.courses, staleTime: 60_000, enabled })
  const courseId = courses.data?.[0]?.id
  const course = useQuery({ queryKey: ['course', courseId], queryFn: () => learn.course(courseId as string), enabled: !!courseId, staleTime: 60_000 })
  const unitId = useMemo(() => {
    const units = course.data?.sections.flatMap((s) => s.units) ?? []
    const open = units.filter((u) => u.status !== 'locked')
    const hit = [...open].reverse().find((u) => /cafe|caf|bar\b|kissaten|cafeteria|restaurant|conversation/i.test(u.slug))
    return hit?.id
  }, [course.data])
  const unit = useQuery({ queryKey: ['unit', unitId], queryFn: () => learn.unit(unitId as string), enabled: !!unitId, staleTime: 60_000 })
  return unit.data?.sentences.slice(0, 4) ?? []
}

/**
 * The Speaking route: five areas (Adventure Map, Free Conversation, Guided Quests, Speaking Journal, Character Collection) in one page, chosen
 * with `?area=`. A quest or character picked in one area opens the live conversation in another. Everything uses the same speaking
 * endpoints, language catalogue and Gemini Live session as before: only the way in changed.
 */
export default function Speaking() {
  const { t } = useI18n()
  const options = useQuery({ queryKey: ['speaking', 'options'], queryFn: speaking.options })
  const prefs = useQuery({ queryKey: ['settings'], queryFn: settingsApi.get, staleTime: 60_000 })
  const adventure = useQuery({ queryKey: ['speaking', 'adventure'], queryFn: speaking.adventure, staleTime: 5 * 60_000 })
  const [params, setParams] = useSearchParams()
  const asked = params.get('area')
  const area: Area = AREAS.includes(asked as Area) ? (asked as Area) : 'map'
  const questId = params.get('quest')
  const characterId = params.get('character')
  const location = params.get('location') ?? 'all'

  const go = (next: Area, extra: Record<string, string> = {}) => setParams({ area: next, ...extra })
  const goNext = (a: SpeakingNextActivity) => {
    if ((a.kind === 'quest' || a.kind === 'retry-quest') && a.quest_id) go('quests', { quest: a.quest_id })
    else go('free')
  }

  if (options.isPending) return <LoadingBlock rows={3} />
  if (options.isError) return <ErrorState error={options.error} onRetry={() => void options.refetch()} />
  if (!options.data.available || options.data.scenarios.length === 0) {
    return (
      <div className="state panel">
        <Mascot mood="sleep" size={120} />
        <h1>{t('speak.soon')}</h1>
        <p>{t('speak.soon.text')}</p>
        <Link className="btn btn-soft" to="/app/practice">{t('practice.allTopics')}</Link>
      </div>
    )
  }

  const nav = <AreaNav area={area} onSelect={(a) => go(a)} />
  const characters = adventure.data?.characters ?? []
  const quest = questId ? adventure.data?.locations.flatMap((l) => l.quests).find((q) => q.id === questId) : undefined
  const flowProps = {
    options: options.data, learningCode: prefs.data?.learning_language.code ?? 'de', interfaceName: prefs.data?.interface_language.name ?? 'English',
    characters, nav, onNext: goNext,
  }

  if (area === 'free') return <SpeakingFlow key={`free-${characterId ?? ''}`} {...flowProps} mode="free" initialCharacter={characterId ?? adventure.data?.default_character} characterChosen={!!characterId} />
  if (area === 'quests' && questId) {
    if (adventure.isPending) return <LoadingBlock rows={3} />
    if (quest) return <SpeakingFlow key={`quest-${quest.id}`} {...flowProps} mode="quest" quest={quest} />
  }

  const body = adventure.isPending ? <LoadingBlock rows={4} /> : adventure.isError || !adventure.data ? (
    <ErrorState error={adventure.error} onRetry={() => void adventure.refetch()} />
  ) : area === 'map' ? (
    <AdventureMap adventure={adventure.data} onOpen={(id) => go('quests', { location: id })} onFree={() => go('free')} onStart={(q: SpeakingQuest) => go('quests', { quest: q.id })} />
  ) : area === 'quests' ? (
    <QuestBoard adventure={adventure.data} locationId={location} onLocation={(id) => go('quests', { location: id })} onStart={(q: SpeakingQuest) => go('quests', { quest: q.id })} />
  ) : area === 'characters' ? (
    <CharacterCollection characters={adventure.data.characters} onTalk={(c: SpeakingCharacter) => go('free', { character: c.id })} />
  ) : <Journal onNext={goNext} onStart={() => go('free')} />
  return <div className="stack sp-page">{nav}{area === 'journal' ? <Journal onNext={goNext} onStart={() => go('free')} /> : body}</div>
}

interface FlowProps {
  options: SpeakingOptions
  learningCode: string
  interfaceName: string
  characters: SpeakingCharacter[]
  nav: ReactNode
  onNext: (a: SpeakingNextActivity) => void
  mode: 'free' | 'quest'
  quest?: SpeakingQuest
  initialCharacter?: string
  /** The learner already picked this character (in the Character Collection), so the setup never asks again. */
  characterChosen?: boolean
}

function SpeakingFlow({ options, learningCode, interfaceName, characters, nav, onNext, quest, initialCharacter, characterChosen = false }: FlowProps) {
  const { t } = useI18n()
  const reduce = useReducedMotion()
  const renderer = useRenderer()
  const queryClient = useQueryClient()

  const [phase, setPhase] = useState<Phase>('stage')
  const [choice, setChoice] = useState<Choice>({
    language: options.defaults.language, scenario: quest ? quest.scenario : options.defaults.scenario, level: options.defaults.level,
  })
  const [characterId, setCharacterId] = useState(initialCharacter ?? 'orion')
  const [changingCharacter, setChangingCharacter] = useState(false) // the learner chose a character in the collection and now wants a different one
  const [hintsShown, setHintsShown] = useState(0)
  const [cueNote, setCueNote] = useState('')
  const [reconnecting, setReconnecting] = useState(false)
  const [status, setStatus] = useState<LiveStatus | 'idle' | 'starting'>('idle')
  const [lines, setLines] = useState<Line[]>([])
  const [error, setError] = useState<string | null>(null)
  const [errorKind, setErrorKind] = useState<LiveErrorKind | null>(null)
  const [youTalking, setYouTalking] = useState(false)
  const [partnerTalking, setPartnerTalking] = useState(false)
  const [learnerSpoke, setLearnerSpoke] = useState(false)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [failed3d, setFailed3d] = useState(false)
  const [screen, setScreen] = useState<'language' | 'start' | 'talk'>(quest ? 'start' : 'language') // step 1: choose the language; step 2: set up; step 3: the live conversation
  const [confirmChange, setConfirmChange] = useState(false)
  const [muted, setMuted] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const session = useRef<LiveSession | null>(null)
  const liveSince = useRef<number | null>(null)
  const clientSessionId = useRef(createClientSessionId())

  const language: SpeakingLanguage | undefined = options.languages.find((l) => l.code === choice.language)
  const character: SpeakingCharacter | null = characters.find((c) => c.id === (quest ? quest.character_id : characterId)) ?? null
  const scenario = options.scenarios.find((s) => s.id === choice.scenario) ?? options.scenarios[0]
  const phrases = useTryPhrases(choice.language === learningCode)

  useEffect(() => () => session.current?.stop(), [])

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && session.current) {
        if (typeof session.current.stopForBackground === 'function') {
          session.current.stopForBackground(t('speak.err.mic.background'))
        } else {
          session.current.stop()
        }
        session.current = null
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    const unsubscribe = isNativePlatform()
      ? subscribeAppVisibility((isActive) => {
          if (!isActive && session.current) {
            if (typeof session.current.stopForBackground === 'function') {
              session.current.stopForBackground(t('speak.err.mic.background'))
            } else {
              session.current.stop()
            }
            session.current = null
          } else if (isActive && (errorKind === 'mic-denied' || errorKind === 'mic-permanent')) {
            void checkMicrophonePermission().then((perm) => {
              if (perm === 'granted') {
                setError(null)
                setErrorKind(null)
              }
            })
          }
        })
      : null
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      unsubscribe?.()
    }
  }, [errorKind, t])

  useEffect(() => {
    if (!confirmChange) return
    return registerBackOverlay(() => setConfirmChange(false))
  }, [confirmChange])

  const bankTime = () => {
    if (liveSince.current !== null) {
      const elapsed = Math.max(0, (Date.now() - liveSince.current) / 1000)
      liveSince.current = null
      setSeconds((s) => s + elapsed)
    }
  }

  const begin = async (reconnect = false) => {
    setError(null)
    setErrorKind(null)
    if (!reconnect) {
      setLines([])
      setSeconds(0)
      liveSince.current = null
      clientSessionId.current = createClientSessionId()
    }
    setLearnerSpoke(false)
    setStream(null)
    setConfirmChange(false)
    setStatus('starting')
    setReconnecting(reconnect)
    setHintsShown(reconnect ? hintsShown : 0)
    setCueNote('')
    setPhase('stage')
    setScreen('talk') // Start opens a fresh page for the live conversation
    if (isNativePlatform()) {
      const perm = await ensureMicrophonePermission()
      if (perm !== 'granted') {
        const permKind = perm === 'permanently-denied' ? 'mic-permanent' : 'mic-denied'
        setStatus('error')
        setReconnecting(false)
        setErrorKind(permKind)
        setError(
          perm === 'permanently-denied'
            ? t('speak.err.mic.permanent')
            : 'Microphone access was blocked. Allow the microphone and press Reconnect.',
        )
        return
      }
    }
    try {
      const out = await speaking.session(quest ? quest.scenario : scenario.id, choice.language, choice.level, quest ? { quest: quest.id } : character ? { character: character.id } : {})
      const live = new LiveSession(out, {
        onStatus: (s) => {
          setStatus(s)
          if (s !== 'connecting') setReconnecting(false)
          if (s === 'live' && liveSince.current === null) liveSince.current = Date.now()
          if (s === 'paused' || s === 'ended' || s === 'error') bankTime()
          if (s !== 'live') { setYouTalking(false); setPartnerTalking(false) }
          if (s === 'ended' || s === 'error') setStream(null)
        },
        onError: (message, kind) => { setError(message); setErrorKind(kind ?? 'failed') },
        onLevel: (talking) => {
          setYouTalking(talking)
          if (talking) setLearnerSpoke(true)
          setStream((cur) => cur ?? live.micStream)
        },
        onSpeaking: setPartnerTalking,
        onCaption: (speaker, text, done) =>
          setLines((prev) => {
            const next = [...prev]
            const last = next[next.length - 1]
            if (done) return next.map((l) => (l.speaker === speaker ? { ...l, done: true } : l))
            if (last && last.speaker === speaker && !last.done) next[next.length - 1] = { ...last, text: last.text + text }
            else next.push({ speaker, text, done: false })
            return next
          }),
      })
      if (muted) live.setSpeakerMuted(true)
      live.prewarmPlayback?.()
      session.current = live
      live.start()
    } catch (e) {
      setStatus('idle')
      if (!reconnect) setScreen('start') // the session could not be created: back to the setup page, where the reason is shown
      if (e instanceof ApiError && e.status === 429) setError(t('speak.limit') + (e.retryAfter ? ` ${t('speak.limitIn', { n: Math.ceil(e.retryAfter / 60) })}` : ''))
      else if (e instanceof ApiError && e.status === 503) setError(t('speak.unavailable'))
      else if (e instanceof ApiError && (e.status === 404 || e.status === 422)) setError(e.message)
      else setError(e instanceof ApiError ? e.message : t('speak.failed'))
    }
  }

  const end = () => {
    const totalSeconds = Math.min(3600, Math.max(0, Math.round(seconds + (liveSince.current ? (Date.now() - liveSince.current) / 1000 : 0))))
    session.current?.stop()
    session.current = null
    if (language && lines.length > 0) {
      const sid = clientSessionId.current
      void submitJournalOnce(sid, () =>
        speaking.createJournal({
          client_session_id: sid,
          language: language.code,
          level: choice.level,
          scenario: scenario.id,
          duration_seconds: totalSeconds,
          turns: toTurns(lines),
          ...(character ? { character: character.id } : {}),
          ...(quest ? { quest: quest.id } : {}),
        }),
      )
        .then(() => {
          void queryClient.invalidateQueries({ queryKey: ['speaking', 'journal'] })
        })
        .catch(() => {})
    }
    setPhase('summary')
  }

  const toggleSpeaker = () => {
    const next = !muted
    setMuted(next)
    session.current?.setSpeakerMuted(next)
  }

  const connecting = status === 'starting' || status === 'connecting'
  const live = status === 'live'
  const paused = status === 'paused'
  const active = connecting || live || paused
  const mood: MascotMood = partnerTalking ? 'speaking' : live ? 'listening' : active ? 'thinking' : 'idle'

  // Forget the previous conversation completely (captions, timer, summary, errors), so the next language starts clean.
  const resetConversation = () => {
    setLines([])
    setSeconds(0)
    liveSince.current = null
    clientSessionId.current = createClientSessionId()
    setLearnerSpoke(false)
    setYouTalking(false)
    setPartnerTalking(false)
    setStream(null)
    setError(null)
    setErrorKind(null)
    setConfirmChange(false)
    setStatus('idle')
    setPhase('stage')
  }
  // Step 1 -> step 2: pressing a card chooses that language for THIS conversation only (nothing is saved) and moves on.
  const chooseLanguage = (code: string) => {
    resetConversation()
    setChoice({ ...choice, language: code })
    setScreen('start')
  }
  // Step 2 -> step 1. While a conversation is running this would end it, so it asks first.
  const changeLanguage = () => {
    if (active) {
      setConfirmChange(true)
    } else {
      resetConversation()
      setScreen('language')
    }
  }
  const confirmSwitch = () => {
    session.current?.stop()
    session.current = null
    resetConversation()
    setScreen('language')
  }

  useEffect(() => {
    if (phase !== 'stage' || screen !== 'talk' || !active) return
    return registerActiveSessionGuard(() => ({
      title: t('native.leave.title'),
      message: t('native.leave.speaking'),
      confirmLabel: t('native.leave.confirm'),
      cancelLabel: t('native.leave.stay'),
      onConfirmLeave: () => {
        session.current?.stop()
        session.current = null
        resetConversation()
        setScreen(quest ? 'start' : 'language')
      },
    }))
  }, [phase, screen, active, quest, t])

  useEffect(() => {
    if (phase === 'summary') {
      return registerBackInterceptor(() => {
        resetConversation()
        setScreen(quest ? 'start' : 'language')
        return true
      })
    }
    if (screen === 'talk' && !active) {
      return registerBackInterceptor(() => {
        resetConversation()
        setScreen('start')
        return true
      })
    }
    if (screen === 'start' && !quest) {
      return registerBackInterceptor(() => {
        resetConversation()
        setScreen('language')
        return true
      })
    }
    return undefined
  }, [phase, screen, active, quest])

  // Conversation progress comes from real events: tutor audio playing, microphone hearing speech, session ended.
  const step: Step = status === 'ended' ? 4 : !live ? 0 : youTalking ? 2 : partnerTalking ? (learnerSpoke ? 3 : 1) : 2
  const steps = [t('speak.step.listen'), t('speak.step.speak'), t('speak.step.respond'), t('speak.step.complete')]
  const lastLine = lines[lines.length - 1]
  const processing = live && !partnerTalking && !youTalking && learnerSpoke && lastLine?.speaker === 'you'
  const micState = paused ? 'paused' : partnerTalking ? 'speaking' : youTalking ? 'listening' : processing ? 'processing' : live ? 'ready' : 'idle'
  const micText = {
    paused: t('speak.mic.paused'), speaking: t('speak.mic.speaking'), listening: t('speak.mic.listening'),
    processing: t('speak.mic.processing'), ready: t('speak.mic.ready'), idle: t('speak.mic.idle'),
  }[micState]
  const statusText = connecting ? (reconnecting ? t('speak.status.reconnecting') : t('speak.status.connecting')) : live ? t('speak.status.live') : paused ? t('speak.status.paused') : status === 'ended' ? t('speak.status.ended') : status === 'error' ? t('speak.failed') : t('speak.status.ready')
  const turnText = live ? (partnerTalking ? t('speak.turn.partner') : t('speak.turn.you')) : ''
  const lastPartner = [...lines].reverse().find((l) => l.speaker === 'waiter' && l.text.trim())
  const greeting = GREETING[choice.language]
  const use3d = renderer === 'webgl' && !failed3d && !reduce
  // The character portrait follows only real session state: its mouth moves only while tutor audio is actually playing.
  const avatarState: AvatarState = status === 'error' || status === 'ended' ? 'disconnected'
    : paused ? 'idle' : partnerTalking ? 'speaking' : youTalking ? 'listening' : processing ? 'thinking' : 'idle'
  const avatarLabel = { idle: t('speak.char.state.idle'), listening: t('speak.char.state.listening'), thinking: t('speak.char.state.thinking'), speaking: t('speak.char.state.speaking'), disconnected: t('speak.char.state.disconnected') }[avatarState]

  // Text requests into the running session (hint, slower, repeat, translate, explain). They work only while the session is really live.
  const sendCue = (kind: 'slower' | 'repeat' | 'translate' | 'explain' | 'hint') => {
    if (!language) return
    const name = character?.name ?? t('speak.tutor')
    const cues = {
      slower: 'Please speak more slowly and clearly from now on.',
      repeat: `Please repeat your last sentence slowly, in ${language.name}.`,
      translate: `Please translate your last sentence into ${interfaceName}, then carry on in ${language.name}.`,
      explain: `Please explain your last sentence in simple ${interfaceName}, then carry on in ${language.name}.`,
      hint: `I need a hint. Give me a short hint, in ${language.name}, about what I could say next. Do not take over the conversation.`,
    }
    setCueNote(session.current?.sendCue(cues[kind]) ? t('speak.call.sent', { name }) : t('speak.call.needlive'))
  }
  const askHint = () => {
    if (quest && hintsShown < quest.hints.length) { setHintsShown(hintsShown + 1); return } // the quest's own hints first: no model call needed
    sendCue('hint')
  }

  // Ending the conversation opens the summary on its OWN page (the stage, captions and controls are not shown with it).
  if (phase === 'summary' && language) {
    return (
      <SpeakSummary
        clientSessionId={clientSessionId.current}
        language={language} level={choice.level} scenarioId={scenario.id} seconds={seconds + (liveSince.current ? (Date.now() - liveSince.current) / 1000 : 0)}
        turns={toTurns(lines)} onAgain={() => void begin()} onChange={() => { resetConversation(); setScreen('language') }}
        character={character} quest={quest ?? null} onNext={onNext}
      />
    )
  }

  const flatTutor = (size: number) => (
    <div className={`ad-flat-tutor ${partnerTalking ? 'is-talking' : ''}`}>
      <Mascot mood={mood} size={size} float={!active && !reduce} />
    </div>
  )
  const tutorVisual = (variant: 'stage' | 'call') => {
    const fallback = flatTutor(variant === 'call' ? 300 : 210)
    return use3d ? (
      <Guard fallback={fallback} onError={() => setFailed3d(true)}>
        <Suspense fallback={fallback}>
          <AdventureScene variant={variant} partnerTalking={partnerTalking} learnerTalking={youTalking} live={live} animate={!reduce} onFail={() => setFailed3d(true)} />
        </Suspense>
      </Guard>
    ) : fallback
  }

  const errorNotice = error && (
    <div className="notice notice-error" role="alert">
      <div>
        <p>{error}</p>
        {errorKind === 'mic-denied' && <p className="small">{t('speak.err.mic.help')}</p>}
        {errorKind === 'mic-permanent' && <p className="small">{t('speak.err.mic.permanent')}</p>}
        {errorKind === 'connection-lost' && <p className="small">{t('speak.err.lost.help')}</p>}
      </div>
      {(errorKind === 'mic-permanent' || (errorKind === 'mic-denied' && isNativePlatform())) && (
        <button type="button" className="btn btn-sm btn-soft" onClick={() => void openAppSettings()}>
          {t('speak.err.mic.openSettings')}
        </button>
      )}
    </div>
  )

  // ---------------------------------------------------------------- step 3: the live conversation (its own page, like a call with the tutor)
  if (screen === 'talk' && language) {
    const youLine = [...lines].reverse().find((l) => l.speaker === 'you' && l.text.trim())
    return (
      <div className="stack sp-page">
        <section className="ad-stage ad-call" aria-label={t('speak.call.label', { language: language.name })} data-renderer={use3d ? 'webgl' : 'svg'}>
          
          <div className="ad-content ad-call-content">
            <header className="ad-call-top">
              <h1 className="ad-call-title">
                {language.flag && <LanguageFlag code={language.code} height={18} />}
                <span lang={language.code}>{language.native_name}</span>
                <span className="ad-call-sub">{language.name} &middot; {quest ? quest.title : scenario.title} &middot; {choice.level}</span>
              </h1>
              <div className="ad-call-meta">
                <CallTimer base={seconds} since={liveSince.current} running={live} label={t('speak.call.time')} />
                <button type="button" className="btn btn-soft btn-sm" onClick={changeLanguage}>{t('speak.switch')}</button>
              </div>
            </header>

            {confirmChange && (
              <div className="sp-confirm" role="alertdialog" aria-labelledby="sp-switch-q">
                <p id="sp-switch-q">{t('speak.switch.confirm')}</p>
                <div className="row">
                  <button type="button" className="btn btn-danger btn-sm" onClick={confirmSwitch}>{t('speak.switch.yes')}</button>
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => setConfirmChange(false)}>{t('speak.switch.no')}</button>
                </div>
              </div>
            )}

            <div className="ad-call-stage">
              <p className={`ad-call-bubble ${partnerTalking ? 'is-talking' : ''}`} role="status" aria-live="polite" lang={lastPartner ? language.code : undefined}>
                {lastPartner ? lastPartner.text : connecting ? t('speak.status.connecting') : live ? t('speak.call.waiting') : statusText}
              </p>
              <div className={`ad-tutor ad-tutor-call ${partnerTalking ? 'is-talking' : ''} ${live && !partnerTalking ? 'is-listening' : ''}`} aria-hidden={!character}>
                {character ? <CharacterPortrait avatar={character.avatar} state={avatarState} size={300} /> : tutorVisual('call')}
              </div>
              <p className="ad-call-name">{character ? `${character.name} - ${character.title}` : t('speak.call.tutor')}</p>
              {character && <p className="ad-call-state" role="status" aria-live="polite">{avatarLabel}</p>}
              {youLine && <p className="ad-call-you" lang={language.code} dir="auto"><strong>{t('speak.you')}:</strong> {youLine.text}</p>}
              {turnText && <p className="sp-turn" aria-live="polite">{turnText}</p>}
            </div>

            {quest && (
              <aside className="ad-quest-panel" aria-label={t('speak.call.objective')}>
                <h2>{t('speak.call.objective')}: {quest.title}</h2>
                <ul>{quest.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
                {hintsShown > 0 && (
                  <div className="ad-hints" aria-live="polite">
                    <strong>{t('speak.call.hints.title')}</strong>
                    <ul>{quest.hints.slice(0, hintsShown).map((h) => <li key={h}>{h}</li>)}</ul>
                  </div>
                )}
                <p className="muted small">{t('speak.quest.checked')}</p>
              </aside>
            )}

            {active && (
              <ol className="sp-steps ad-call-steps" aria-label={t('speak.progress')}>
                {steps.map((label, i) => (
                  <li key={label} className={step === i + 1 ? 'is-current' : step > i + 1 || step === 4 ? 'is-done' : ''} aria-current={step === i + 1 ? 'step' : undefined}>
                    <span className="sp-step-num">{i + 1}</span>
                    {label}
                  </li>
                ))}
              </ol>
            )}

            <div className="ad-assist" role="group" aria-label={t('speak.call.controls', { name: character?.name ?? t('speak.tutor') })}>
              <button type="button" className="ad-assist-btn" disabled={!live} onClick={askHint}><Lightbulb size={16} aria-hidden /> {t('speak.call.hint')}</button>
              <button type="button" className="ad-assist-btn" disabled={!live} onClick={() => sendCue('slower')}><Gauge size={16} aria-hidden /> {t('speak.call.slower')}</button>
              <button type="button" className="ad-assist-btn" disabled={!live} onClick={() => sendCue('repeat')}><Repeat size={16} aria-hidden /> {t('speak.call.repeat')}</button>
              <button type="button" className="ad-assist-btn" disabled={!live} onClick={() => sendCue('translate')}><TranslateIcon size={16} aria-hidden /> {t('speak.call.translate')}</button>
              <button type="button" className="ad-assist-btn" disabled={!live} onClick={() => sendCue('explain')}><MessageCircleQuestion size={16} aria-hidden /> {t('speak.call.explain')}</button>
            </div>
            {cueNote && <p className="ad-assist-note small" role="status" aria-live="polite">{cueNote}</p>}

            <div className="ad-dock" role="group" aria-label={t('speak.toolbar.label')}>
              <button
                type="button"
                className={`ad-speaker ${partnerTalking && !muted ? 'is-talking' : ''}`}
                aria-pressed={muted}
                aria-label={muted ? t('speak.speaker.unmute') : t('speak.speaker.mute')}
                onClick={toggleSpeaker}
              >
                {muted ? <VolumeX size={24} aria-hidden /> : <Volume2 size={24} aria-hidden />}
                <span className="ad-speaker-text">{muted ? t('speak.speaker.off') : t('speak.speaker.on')}</span>
              </button>

              <div className="ad-dock-mic">
                <button
                  type="button"
                  className={`sp-mic sp-mic-big is-${micState}`}
                  disabled={!(live || paused)}
                  aria-label={paused ? t('speak.mic.unmute') : t('speak.mic.mute')}
                  onClick={() => (paused ? session.current?.resume() : session.current?.pause())}
                >
                  {paused ? <MicOff size={32} aria-hidden /> : <Mic size={32} aria-hidden />}
                </button>
                <p className={`sp-mic-state is-${micState}`} role="status" aria-live="polite">{micText}</p>
                <Waveform stream={live ? stream : null} active={live && !!stream} reduced={!!reduce} />
              </div>

              <div className="ad-dock-side">
                <p role="status" aria-live="polite" aria-label={t('speak.conn.label')} className={`sp-ready ${live ? 'is-live' : connecting ? 'is-busy' : status === 'error' ? 'is-error' : ''}`}>
                  <span className="sp-dot" aria-hidden /> {statusText}
                </p>
                <div className="ad-actions">
                  {(live || paused) && (
                    paused ? (
                      <button type="button" className="btn btn-soft" onClick={() => session.current?.resume()}><Play size={18} aria-hidden /> {t('speak.resume')}</button>
                    ) : (
                      <button type="button" className="btn btn-soft" onClick={() => session.current?.pause()}><Pause size={18} aria-hidden /> {t('speak.pause')}</button>
                    )
                  )}
                  {active ? (
                    <button type="button" className="btn btn-danger btn-lg ad-go" onClick={end}><Square size={18} aria-hidden /> {t('speak.end')}</button>
                  ) : (
                    <>
                      <button type="button" className="btn btn-go btn-lg ad-go" onClick={() => void begin(status === 'error')}>
                        <RefreshCw size={18} aria-hidden /> {status === 'error' ? t('speak.reconnect') : t('speak.again')}
                      </button>
                      {lines.length > 0 && <button type="button" className="btn btn-soft" onClick={end}>{t('speak.sum.see')}</button>}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {errorNotice}

        <section className="card" aria-label={t('speak.captions')} aria-live="polite">
          <h2>{t('speak.captions')}</h2>
          {lines.length === 0 ? <p className="muted">{t('speak.transcript.empty')}</p> : (
            <ul className="captions sp-transcript">
              {lines.map((l, i) => (
                <li key={i} className={l.speaker === 'you' ? 'is-you' : 'is-waiter'}>
                  <strong>{l.speaker === 'you' ? t('speak.you') : t('speak.tutor')}:</strong>{' '}
                  <span lang={language.code} dir="auto">{l.text}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">{t('speak.transcript.note', { language: language.name })}</p>
        </section>

        {phrases.length > 0 && choice.language === learningCode && (
          <section className="card sp-try" aria-label={t('speak.try')}>
            <h2>{t('speak.try')}</h2>
            <ul>
              {phrases.map((p) => (
                <li key={p.id}>
                  <button type="button" className="sp-phrase" onClick={() => speakAloud(p.text, learningCode)} aria-label={t('speak.try.hear', { phrase: p.text })}>
                    <Volume2 size={16} aria-hidden />
                    <span className="sp-phrase-text" lang={learningCode}>{p.text}</span>
                    <span className="sp-phrase-meaning">{p.translation}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    )
  }

  // ---------------------------------------------------------------- steps 1 and 2: choose the language, then set up
  return (
    <div className="stack sp-page">
      {nav}
      <section className="ad-stage" aria-label={t('speak.scene.label')} data-renderer={use3d ? 'webgl' : 'svg'}>
        

        <div className="ad-content">
          <div className="ad-board"><Mic size={20} aria-hidden /> <span>{t('speak.hero.board')}</span></div>

          <div className={`ad-main ${screen === 'start' ? 'is-setup' : ''}`}>
            <div className="ad-left">
              {characterChosen && !quest && character && screen === 'language' && <ChosenCharacter character={character} onChange={() => { setChangingCharacter(true); setScreen('start') }} />}
              {screen === 'language' ? (
                <>
                  <header className="ad-hero">
                    <h1>{t('speak.hero.lets')} <span className="ad-talk">{t('speak.hero.talk')}</span><Sparkles className="ad-spark" size={26} aria-hidden /></h1>
                    <p className="ad-lead"><strong>{t('speak.hero.lead')}</strong><br />{t('speak.hero.lead2')}</p>
                  </header>

                  <h2 id="sp-lang-h" className="sr-only">{t('speak.setup.language')}</h2>
                  <LanguageCards languages={options.languages} current={choice.language} onChoose={chooseLanguage} labelledBy="sp-lang-h" />

                </>
              ) : (
                <>
                  <header className="ad-hero">
                    <h1>{t('speak.s2.title')}</h1>
                    <p className="ad-lead">{t('speak.s2.lead')}</p>
                  </header>

                  {language && <LanguageSummary lang={language} onChange={changeLanguage} />}

                  <details className="ad-about">
                    <summary>{t('speak.about.summary')}</summary>
                    <p className="small">{t('speak.setup.limits')}</p>
                    <p className="small">{t('speak.privacy')}</p>
                  </details>
                  {greeting ? (
                    <p className="ad-bubble ad-bubble-hello" lang={choice.language}>
                      <span>{greeting}</span>
                      <button type="button" className="ad-bubble-btn" aria-label={t('speak.greeting.hear', { text: greeting })} onClick={() => speakAloud(greeting, choice.language)}>
                        <Volume2 size={16} aria-hidden />
                      </button>
                    </p>
                  ) : null}
                </>
              )}
            </div>

            {screen === 'language' && (
              <div className="ad-right">
                {greeting ? (
                  <p className="ad-bubble ad-bubble-hello" lang={choice.language}>
                    <span>{greeting}</span>
                    <button type="button" className="ad-bubble-btn" aria-label={t('speak.greeting.hear', { text: greeting })} onClick={() => speakAloud(greeting, choice.language)}>
                      <Volume2 size={16} aria-hidden />
                    </button>
                  </p>
                ) : null}

                <div className="ad-tutor" aria-hidden>
                  {tutorVisual('stage')}
                </div>

                <ul className="ad-signs" aria-hidden>
                  <li>{t('speak.sign.practice')}</li>
                  <li>{t('speak.sign.improve')}</li>
                  <li>{t('speak.sign.confident')}</li>
                  <li>{t('speak.sign.explore')}</li>
                </ul>
              </div>
            )}
          </div>

          {screen === 'start' && quest && (
            <section className="ad-quest-card card" aria-label={t('speak.quest.setup')}>
              {character && <CharacterPortrait avatar={character.avatar} size={84} />}
              <div>
                <h2>{t('speak.quest.setup')}: {quest.title}</h2>
                <p>{quest.description}</p>
                <p className="muted small">{t('speak.quest.difficulty', { level: quest.level })}{character ? ` · ${t('speak.quest.with', { name: character.name })}` : ''}</p>
                <h3 className="ad-quest-sub">{t('speak.quest.objectives')}</h3>
                <ul className="ad-quest-goals">{quest.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
                <p className="muted small">{t('speak.quest.checked')}</p>
              </div>
            </section>
          )}

          {screen === 'start' && !quest && characters.length > 0 && !(characterChosen && !changingCharacter && character) && (
            <CharacterPicker characters={characters} value={characterId} onChange={setCharacterId} />
          )}

          {screen === 'start' && (
            <div className="ad-toolbar ad-setup sk-dock" role="group" aria-label={t('speak.setup.group')}>
              {!quest && characters.length > 0 && characterChosen && !changingCharacter && character && (
                <ChosenCharacter character={character} compact onChange={() => setChangingCharacter(true)} />
              )}
              {!quest && (
                <div className="ad-field">
                  <label htmlFor="sp-scenario">{t('speak.setup.scenario')}</label>
                  <span className="sk-select">
                    <MessageSquareText size={17} aria-hidden className="sk-select-icon" />
                    <select id="sp-scenario" className="input" value={choice.scenario} aria-describedby="sp-scenario-d" onChange={(e) => setChoice({ ...choice, scenario: e.target.value })}>
                      {options.scenarios.map((sc) => <option key={sc.id} value={sc.id}>{sc.title}</option>)}
                    </select>
                  </span>
                  <span id="sp-scenario-d" className="sr-only">{scenario.description}</span>
                </div>
              )}
              <div className="ad-field">
                <label htmlFor="sp-level">{t('speak.setup.level')}</label>
                <span className="sk-select">
                  <Gauge size={17} aria-hidden className="sk-select-icon" />
                  <select id="sp-level" className="input" value={choice.level} onChange={(e) => setChoice({ ...choice, level: e.target.value as Choice['level'] })}>
                    {options.levels.map((lv) => <option key={lv} value={lv}>{`${lv} · ${t(`speak.level.${lv}` as MessageKey)}`}</option>)}
                  </select>
                </span>
              </div>
              <button type="button" className="sk-talk sk-start-main" disabled={!language?.supported} onClick={() => void begin()}>
                <Mic size={20} aria-hidden /> <span>{quest ? t('speak.quest.start') : t('speak.start')}</span> <ArrowRight size={18} aria-hidden className="sk-start-arrow" />
              </button>
            </div>
          )}
        </div>
      </section>

      {errorNotice}

      {screen === 'start' && (
        <section className="card row between">
          <div>
            <h2>{t('speak.drills')}</h2>
            <p className="muted">{t('speak.drills.text')}</p>
          </div>
          <Link className="btn btn-soft" to="/app/learn"><MapIcon size={18} aria-hidden /> {t('speak.toPath')}</Link>
        </section>
      )}
    </div>
  )
}
