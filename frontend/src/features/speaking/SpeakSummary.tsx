import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ArrowRight, Check, CheckCircle2, Circle, Loader2, Minus, Mic, RefreshCw, Settings2 } from 'lucide-react'
import { ApiError } from '../../api/client'
import { speaking } from '../../api/endpoints'
import type {
  Level, ReviewAgentEvent, ReviewAgentName, SpeakingAdventure, SpeakingCharacter, SpeakingFeedback, SpeakingFeedbackRequest, SpeakingJournalEntry,
  SpeakingLanguage, SpeakingNextActivity, SpeakingQuest, SpeakingTurn,
} from '../../api/types'
import { useI18n, type MessageKey } from '../../i18n/i18n'
import { LoadingBlock } from '../../ui/primitives'
import { LanguageLabel } from './LanguageCards'
import { createClientSessionId, journal, submitJournalOnce } from './journalStore'
import { SpeakDrill } from './SpeakDrill'

const MAX_SUMMARY_POLLS = 45

export function formatDuration(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

/** What goes to the review endpoint: the last 60 non-empty turns, each cut to the length the server accepts. */
export function toTurns(lines: { speaker: 'you' | 'waiter'; text: string }[]): SpeakingTurn[] {
  return lines
    .filter((l) => l.text.trim())
    .slice(-60)
    .map((l) => ({ speaker: l.speaker === 'you' ? 'learner' : 'tutor', text: l.text.trim().slice(0, 600) }))
}

/* ---------------------------------------------------------------------------------------------------------------- the review team */
export type AgentState = 'working' | 'done' | 'skipped' | 'failed'
export interface Team {
  planned: ReviewAgentName[]
  state: Partial<Record<ReviewAgentName, AgentState>>
  /** The parts the agents have reported so far, merged. Each agent adds only its own fields. */
  parts: Record<string, unknown>
  nextActivity: SpeakingNextActivity | null
  final: SpeakingFeedback | null
  failed: boolean
}
const EMPTY_TEAM: Team = { planned: [], state: {}, parts: {}, nextActivity: null, final: null, failed: false }

export function teamFromJournalEntry(entry: SpeakingJournalEntry): Team {
  const states = entry.agent_states
  return {
    planned: states?.planned ?? [],
    state: states?.state ?? {},
    parts: states?.parts ?? {},
    nextActivity: states?.next_activity ?? entry.feedback?.next_activity ?? null,
    final: entry.feedback ?? null,
    failed: entry.status === 'failed' && !(entry.feedback?.available ?? false),
  }
}

const TEAM_LABEL: Record<ReviewAgentName, MessageKey> = {
  analyst: 'speak.team.analyst', quest: 'speak.team.quest', practice: 'speak.team.practice', coach: 'speak.team.coach',
}
const STATE_LABEL: Record<AgentState, MessageKey> = {
  working: 'speak.team.working', done: 'speak.team.done', skipped: 'speak.team.skipped', failed: 'speak.team.failed',
}

/** The review so far, in the shape the review sections understand: the finished review when it has arrived, otherwise what the agents have reported. */
export function reviewSoFar(team: Team, learnerTurns: number, seconds: number): SpeakingFeedback | null {
  if (team.final) return team.final
  if (team.planned.length === 0) return null
  const worked = Object.values(team.state).some((s) => s === 'done')
  return {
    available: worked, learner_turns: learnerTurns, duration_seconds: Math.round(seconds), pronunciation: null, note: '',
    next_activity: team.nextActivity,
    summary: worked ? ({
      useful_phrases: [], corrections: [], improved_sentences: [], next_practice: '', ...team.parts,
    } as NonNullable<SpeakingFeedback['summary']>) : null,
  }
}

export function TeamStrip({ team }: { team: Team }) {
  const { t } = useI18n()
  return (
    <ol className="sk-team" aria-label={t('speak.team.label')} aria-live="polite">
      {team.planned.map((agent) => {
        const state: AgentState = team.state[agent] ?? 'working'
        const Icon = state === 'working' ? Loader2 : state === 'done' ? Check : state === 'skipped' ? Minus : AlertCircle
        return (
          <li key={agent} className={`sk-team-agent is-${state}`} data-agent={agent} data-state={state}>
            <Icon size={15} aria-hidden className={state === 'working' ? 'sk-spin' : undefined} />
            <span className="sk-team-name">{t(TEAM_LABEL[agent])}</span>
            <span className="sk-team-state">{t(STATE_LABEL[state])}</span>
          </li>
        )
      })}
    </ol>
  )
}

/**
 * The body of a session review: what the learner said, how the quest went, corrections (each one can be practised out loud), practice built from
 * the mistakes, vocabulary, fluency, and what to do next. Shared by the end-of-session page and the Speaking Journal. Pronunciation is never scored.
 */
export function ReviewBody({
  language, fb, turns, quest, adventure, onNext,
}: {
  language: SpeakingLanguage | { code: string }
  fb: SpeakingFeedback | null
  turns: SpeakingTurn[]
  quest: SpeakingQuest | null
  adventure?: SpeakingAdventure
  onNext?: (activity: SpeakingNextActivity) => void
}) {
  const { t } = useI18n()
  const [practising, setPracticing] = useState<string | null>(null)
  const summary = fb?.summary
  if (!summary) return null

  const questTitle = (id: string | null) => adventure?.locations.flatMap((l) => l.quests).find((q) => q.id === id)?.title ?? ''
  const next = fb?.next_activity
  const nextLabel = !next ? '' : next.kind === 'quest' ? t('speak.sum.next.quest', { title: questTitle(next.quest_id) })
    : next.kind === 'retry-quest' ? t('speak.sum.next.retry', { title: questTitle(next.quest_id) })
    : next.kind === 'practice' ? t('speak.sum.next.practice') : t('speak.sum.next.free')

  return (
    <>
      {quest && summary.objectives && summary.objectives.length > 0 && (
        <section className={`card stack sp-quest-result ${summary.quest_completed ? 'is-done' : ''}`} aria-labelledby="sum-quest">
          <h2 id="sum-quest">{t('speak.sum.quest')}: {quest.title}</h2>
          <p className="sp-quest-verdict" role="status">{summary.quest_completed ? t('speak.sum.quest.done') : t('speak.sum.quest.notyet')}</p>
          <ul className="sp-sum-list sp-objectives">
            {summary.objectives.map((o) => (
              <li key={o.text} className={o.met ? 'is-met' : ''}>
                {o.met ? <CheckCircle2 size={18} aria-hidden /> : <Circle size={18} aria-hidden />}
                <span><strong>{o.text}</strong> <span className="sp-obj-state">{o.met ? t('speak.sum.met') : t('speak.sum.notmet')}</span>
                  {o.met && o.evidence && <span className="muted small sp-obj-evidence"> {t('speak.sum.evidence')}: <q lang={language.code}>{o.evidence}</q></span>}
                </span>
              </li>
            ))}
          </ul>
          <p className="muted small">{t('speak.sum.quest.how')}</p>
        </section>
      )}

      <section className="card stack" aria-labelledby="sum-phrases">
        <h2 id="sum-phrases">{t('speak.sum.phrases')}</h2>
        {summary.useful_phrases.length === 0 ? <p className="muted">{t('speak.sum.empty')}</p> : (
          <ul className="sp-sum-list">
            {summary.useful_phrases.map((p, i) => (
              <li key={i}><span lang={language.code} className="sp-sum-target">{p.text}</span>{p.meaning && <span className="muted"> &mdash; {p.meaning}</span>}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="card stack" aria-labelledby="sum-corr">
        <h2 id="sum-corr">{t('speak.sum.corrections')}</h2>
        {(summary.focus_areas?.length ?? 0) > 0 && (
          <p className="sk-focus" role="status">
            <strong>{t('speak.sum.focus')}:</strong>{' '}
            {summary.focus_areas!.map((f) => <span key={f.category} className="chip">{t('speak.sum.focus.item', { category: f.category, n: f.count })}</span>)}
          </p>
        )}
        {summary.corrections.length === 0 ? <p className="muted">{t('speak.sum.noCorrections')}</p> : (
          <ul className="sp-sum-list">
            {summary.corrections.map((c, i) => (
              <li key={i}>
                <span lang={language.code} className="sp-sum-was">{c.original}</span>
                <span aria-hidden> &rarr; </span><span className="sr-only">{t('speak.sum.better')}: </span>
                <span lang={language.code} className="sp-sum-target">{c.better}</span>
                {c.category && <span className="chip sp-sum-cat">{t('speak.sum.category')}: {c.category}</span>}
                {c.explanation && <p className="muted small">{c.explanation}</p>}
                {c.example && <p className="small">{t('speak.sum.example')}: <span lang={language.code} className="sp-sum-target">{c.example}</span></p>}
                {practising === `c${i}` ? (
                  <SpeakDrill phrases={[{ text: c.better, meaning: c.explanation || null, meaningIsFallback: false }]} lang={language.code} onDone={() => setPracticing(null)} />
                ) : (
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => setPracticing(`c${i}`)}>{t('speak.sum.practise')}</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {(summary.practice?.length ?? 0) > 0 && (
        <section className="card stack sk-practice" aria-labelledby="sum-practice">
          <h2 id="sum-practice">{t('speak.sum.practice')}</h2>
          <p className="muted small">{t('speak.sum.practice.lead')}</p>
          <ol className="sp-sum-list">
            {summary.practice!.map((item, i) => (
              <li key={`${item.target}-${i}`}>
                {item.prompt && <p className="small">{item.prompt}</p>}
                <span lang={language.code} className="sp-sum-target">{item.target}</span>
                {item.hint && <span className="muted small"> &mdash; {item.hint}</span>}
                {practising === `p${i}` ? (
                  <SpeakDrill phrases={[{ text: item.target, meaning: item.hint || null, meaningIsFallback: false }]} lang={language.code} onDone={() => setPracticing(null)} />
                ) : (
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => setPracticing(`p${i}`)} aria-label={`${t('speak.sum.practise')}: ${item.target}`}>{t('speak.sum.practise')}</button>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {summary.improved_sentences.length > 0 && (
        <section className="card stack" aria-labelledby="sum-improved">
          <h2 id="sum-improved">{t('speak.sum.improved')}</h2>
          <ul className="sp-sum-list">{summary.improved_sentences.map((s, i) => <li key={i} lang={language.code} className="sp-sum-target">{s}</li>)}</ul>
        </section>
      )}

      {((summary.vocabulary_used?.length ?? 0) > 0 || (summary.new_vocabulary?.length ?? 0) > 0) && (
        <section className="card stack" aria-labelledby="sum-vocab">
          <h2 id="sum-vocab">{t('speak.sum.vocab')}</h2>
          {(summary.vocabulary_used?.length ?? 0) > 0 && <p className="sp-vocab">{summary.vocabulary_used!.map((w) => <span key={w} lang={language.code} className="chip">{w}</span>)}</p>}
          {(summary.new_vocabulary?.length ?? 0) > 0 && (
            <>
              <h3 className="sp-sum-sub">{t('speak.sum.newvocab')}</h3>
              <ul className="sp-sum-list">
                {summary.new_vocabulary!.map((p, i) => <li key={i}><span lang={language.code} className="sp-sum-target">{p.text}</span>{p.meaning && <span className="muted"> &mdash; {p.meaning}</span>}</li>)}
              </ul>
            </>
          )}
        </section>
      )}

      {(summary.fluency || summary.comprehension) && (
        <section className="card stack" aria-labelledby="sum-fluency">
          <h2 id="sum-fluency">{t('speak.sum.fluency')}</h2>
          {summary.fluency && <p>{summary.fluency}</p>}
          {summary.comprehension && <><h3 className="sp-sum-sub">{t('speak.sum.compre')}</h3><p>{summary.comprehension}</p></>}
        </section>
      )}

      {summary.next_practice && (
        <section className="card stack" aria-labelledby="sum-next">
          <h2 id="sum-next">{t('speak.sum.next')}</h2>
          <p>{summary.next_practice}</p>
        </section>
      )}

      {next && (
        <section className="card sp-next" aria-labelledby="sum-next-act">
          <h2 id="sum-next-act">{t('speak.sum.next.title')}</h2>
          {next.kind === 'practice' ? (
            <Link className="btn btn-go" to="/app/practice">{nextLabel} <ArrowRight size={16} aria-hidden /></Link>
          ) : (
            <button type="button" className="btn btn-go" onClick={() => onNext?.(next)}>{nextLabel} <ArrowRight size={16} aria-hidden /></button>
          )}
        </section>
      )}

      {turns.length > 0 && (
        <details className="card sp-transcript-box">
          <summary>{t('speak.sum.transcript')}</summary>
          <ul className="captions sp-transcript">
            {turns.map((x, i) => (
              <li key={i} className={x.speaker === 'learner' ? 'is-you' : 'is-waiter'}>
                <strong>{x.speaker === 'learner' ? t('speak.you') : t('speak.tutor')}:</strong> <span lang={language.code} dir="auto">{x.text}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  )
}

/**
 * End-of-session summary. Duration and turn counts come from the session itself. The finished conversation is persisted
 * immediately in the learner's Speaking Journal (`POST /speaking/journal`) while the server runs the four-agent review team
 * independently of frontend navigation; if the journal endpoint is absent in legacy mocks it falls back to SSE streaming.
 */
export function SpeakSummary({
  clientSessionId, language, level, scenarioId, seconds, turns, onAgain, onChange, character = null, quest = null, onNext,
}: {
  clientSessionId?: string
  language: SpeakingLanguage
  level: Level
  scenarioId: string
  seconds: number
  turns: SpeakingTurn[]
  onAgain: () => void
  onChange: () => void
  character?: SpeakingCharacter | null
  quest?: SpeakingQuest | null
  onNext?: (activity: SpeakingNextActivity) => void
}) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const learnerTurns = turns.filter((x) => x.speaker === 'learner').length
  const adventure = useQuery({ queryKey: ['speaking', 'adventure'], queryFn: speaking.adventure, staleTime: 5 * 60_000 })
  const [team, setTeam] = useState<Team>(EMPTY_TEAM)
  const [settled, setSettled] = useState(learnerTurns === 0)
  const [entryId, setEntryId] = useState<string | null>(null)
  const [pollTimedOut, setPollTimedOut] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [saveAttempt, setSaveAttempt] = useState(0)
  const sessionId = useRef(clientSessionId ?? createClientSessionId())
  const startedAttempt = useRef(-1)
  const alive = useRef(true)
  const pollTimerRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (pollTimerRef.current !== undefined) window.clearTimeout(pollTimerRef.current)
    }
  }, [])

  const startBoundedPoll = useCallback(
    (id: string) => {
      let attempts = 0
      const step = async () => {
        if (!alive.current) return
        try {
          const latest = await speaking.journalEntry(id)
          if (!alive.current) return
          setTeam(teamFromJournalEntry(latest))
          if (latest.status === 'completed' || latest.status === 'failed') {
            setPollTimedOut(false)
            setSettled(true)
            void queryClient.invalidateQueries({ queryKey: ['speaking', 'journal'] })
            return
          }
          attempts += 1
          if (attempts >= MAX_SUMMARY_POLLS) {
            setPollTimedOut(true)
            setSettled(true)
            return
          }
          pollTimerRef.current = window.setTimeout(() => void step(), 900)
        } catch {
          if (!alive.current) return
          setTeam((cur) => ({ ...cur, failed: true }))
          setSettled(true)
        }
      }
      if (pollTimerRef.current !== undefined) window.clearTimeout(pollTimerRef.current)
      pollTimerRef.current = window.setTimeout(() => void step(), 700)
    },
    [queryClient],
  )

  useEffect(() => {
    if (startedAttempt.current === saveAttempt) return
    startedAttempt.current = saveAttempt

    const clampedSeconds = Math.min(3600, Math.max(0, Math.round(seconds)))

    const startStreamFallback = () => {
      if (learnerTurns === 0) {
        setSettled(true)
        return
      }
      const body: SpeakingFeedbackRequest = {
        language: language.code, level, scenario: scenarioId, duration_seconds: clampedSeconds, turns,
        ...(character ? { character: character.id } : {}), ...(quest ? { quest: quest.id } : {}),
      }
      const onEvent = (name: string, data: unknown) => {
        if (!alive.current) return
        if (name === 'start') {
          const planned = (data as { agents?: ReviewAgentName[] }).agents ?? []
          setTeam((cur) => ({ ...cur, planned, state: Object.fromEntries(planned.map((a) => [a, 'working' as AgentState])) }))
        } else if (name === 'agent') {
          const ev = data as ReviewAgentEvent
          setTeam((cur) => ({
            ...cur,
            state: { ...cur.state, [ev.agent]: ev.status },
            parts: ev.data && ev.agent !== 'coach' ? { ...cur.parts, ...ev.data } : cur.parts,
            nextActivity: ev.agent === 'coach' && ev.data ? ((ev.data as { next_activity?: SpeakingNextActivity }).next_activity ?? null) : cur.nextActivity,
          }))
        } else if (name === 'complete') {
          setTeam((cur) => ({ ...cur, final: data as SpeakingFeedback }))
        }
      }
      speaking.reviewStream(body, onEvent)
        .catch(() => { if (alive.current) setTeam((cur) => ({ ...cur, failed: true })) })
        .finally(() => { if (alive.current) setSettled(true) })
    }

    submitJournalOnce(sessionId.current, () =>
      speaking.createJournal({
        client_session_id: sessionId.current,
        language: language.code,
        level,
        scenario: scenarioId,
        duration_seconds: clampedSeconds,
        turns,
        ...(character ? { character: character.id } : {}),
        ...(quest ? { quest: quest.id } : {}),
      }),
    )
      .then((entry) => {
        void queryClient.invalidateQueries({ queryKey: ['speaking', 'journal'] })
        if (!alive.current) return
        setEntryId(entry.id)
        setPollTimedOut(false)
        setTeam(teamFromJournalEntry(entry))
        if (entry.status === 'completed' || entry.status === 'failed') {
          setSettled(true)
        } else {
          startBoundedPoll(entry.id)
        }
      })
      .catch((err) => {
        if (!alive.current) return
        if (err instanceof ApiError && err.status === 404) {
          startStreamFallback()
          return
        }
        setTeam((cur) => ({ ...cur, failed: true }))
        setSettled(true)
      })
  }, [character, language.code, learnerTurns, level, queryClient, quest, saveAttempt, scenarioId, seconds, startBoundedPoll, turns])

  const retryReview = async () => {
    if (retrying) return
    if (!entryId) {
      setTeam(EMPTY_TEAM)
      setSettled(false)
      setPollTimedOut(false)
      setSaveAttempt((n) => n + 1)
      return
    }
    setRetrying(true)
    setPollTimedOut(false)
    setSettled(false)
    try {
      const entry = await speaking.retryJournal(entryId)
      if (!alive.current) return
      setTeam(teamFromJournalEntry(entry))
      void queryClient.invalidateQueries({ queryKey: ['speaking', 'journal'] })
      if (entry.status === 'completed' || entry.status === 'failed') {
        setSettled(true)
      } else {
        startBoundedPoll(entry.id)
      }
    } catch {
      if (!alive.current) return
      setTeam((cur) => ({ ...cur, failed: true }))
      setSettled(true)
    } finally {
      if (alive.current) setRetrying(false)
    }
  }

  const fb = reviewSoFar(team, learnerTurns, seconds)
  const working = team.planned.some((a) => (team.state[a] ?? 'working') === 'working')
  // Sync latest settled entry into tab memory for callers/tests inspecting journalStore.
  const syncedRevision = useRef('')
  useEffect(() => {
    if (!settled) return
    const key = `${sessionId.current}:${team.final ? 'final' : team.failed ? 'failed' : 'partial'}`
    if (syncedRevision.current === key) return
    syncedRevision.current = key
    journal.set({
      finishedAt: Date.now(), languageCode: language.code, languageName: language.name, level, seconds, mode: quest ? 'quest' : 'free',
      character, quest, turns, feedback: team.final ?? (team.failed ? null : fb),
    })
  }, [character, fb, language.code, language.name, level, quest, seconds, settled, team.failed, team.final, turns])

  const unavailable = team.failed || (fb !== null && !fb.available && !working && learnerTurns > 0)
  return (
    <div className="stack sp-summary">
      <header>
        <h1>{t('speak.sum.title')}</h1>
        <p className="lead">
          <LanguageLabel lang={language} /> &middot; {level} &middot; {quest ? t('speak.sum.mode.quest') : t('speak.sum.mode.free')}
          {character ? ` · ${t('speak.sum.with', { name: character.name })}` : ''}
        </p>
      </header>

      <section className="card sp-stats" aria-label={t('speak.sum.stats')}>
        <div><strong>{formatDuration(seconds)}</strong><span>{t('speak.sum.duration')}</span></div>
        <div><strong>{learnerTurns}</strong><span>{t('speak.sum.turns')}</span></div>
      </section>

      {learnerTurns === 0 && <div className="notice" role="status">{t('speak.sum.none')}</div>}
      {learnerTurns > 0 && team.planned.length === 0 && !team.failed && !pollTimedOut && <LoadingBlock rows={3} />}
      {team.planned.length > 0 && <TeamStrip team={team} />}
      {pollTimedOut && (
        <div className="notice notice-warn row between" role="status">
          <span>{t('speak.journal.pollTimeout')}</span>
          {entryId && (
            <button type="button" className="btn btn-sm btn-soft" disabled={retrying} onClick={() => void retryReview()}>
              <RefreshCw size={15} aria-hidden /> {retrying ? t('speak.journal.retrying') : t('speak.journal.retry')}
            </button>
          )}
        </div>
      )}
      {unavailable && (
        <div className="notice notice-warn row between" role="status">
          <span>{t('speak.sum.unavailable')}</span>
          {learnerTurns > 0 && (
            <button type="button" className="btn btn-sm btn-soft" disabled={retrying} onClick={() => void retryReview()}>
              <RefreshCw size={15} aria-hidden /> {retrying ? t('speak.journal.retrying') : t('speak.journal.retry')}
            </button>
          )}
        </div>
      )}

      <ReviewBody language={language} fb={fb} turns={turns} quest={quest} adventure={adventure.data} onNext={team.final || !working ? onNext : undefined} />

      <p className="muted small">{t('speak.sum.pronunciation')}</p>
      <div className="row">
        <button type="button" className="btn btn-go btn-lg" onClick={onAgain}><Mic size={20} aria-hidden /> {t('speak.again')}</button>
        <button type="button" className="btn btn-soft btn-lg" onClick={onChange}><Settings2 size={20} aria-hidden /> {t('speak.sum.change')}</button>
      </div>
    </div>
  )
}
