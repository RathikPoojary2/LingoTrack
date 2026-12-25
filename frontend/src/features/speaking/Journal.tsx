import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Mic, RefreshCw } from 'lucide-react'
import { ApiError } from '../../api/client'
import { speaking } from '../../api/endpoints'
import type { SpeakingAdventure, SpeakingJournalEntry, SpeakingNextActivity } from '../../api/types'
import { useI18n } from '../../i18n/i18n'
import { ErrorState, LoadingBlock } from '../../ui/primitives'
import { CharacterPortrait } from './CharacterPortrait'
import { journal } from './journalStore'
import { formatDuration, ReviewBody, reviewSoFar, teamFromJournalEntry, TeamStrip } from './SpeakSummary'

const MAX_JOURNAL_POLL_MS = 90_000

/** The explorer's empty page: a small floating island with a compass and a way to start. Nothing here is a made-up record. */
function JournalEmpty({ onStart }: { onStart: () => void }) {
  const { t } = useI18n()
  return (
    <div className="sk-journal-empty sk-glass" role="status">
      <svg viewBox="0 0 220 150" width="220" height="150" aria-hidden focusable="false">
        <defs>
          <linearGradient id="jeTop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#9cf0c3" /><stop offset="1" stopColor="#3fb487" /></linearGradient>
          <linearGradient id="jeRock" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stopColor="#8d86d6" /><stop offset="1" stopColor="#3f3a7d" /></linearGradient>
        </defs>
        <ellipse cx="110" cy="142" rx="52" ry="6" fill="#123b70" opacity="0.18" />
        <path d="M30 80 Q34 118 74 130 Q92 146 110 150 Q128 146 146 130 Q186 118 190 80Z" fill="url(#jeRock)" />
        <ellipse cx="110" cy="80" rx="80" ry="22" fill="url(#jeTop)" />
        <rect x="84" y="46" width="52" height="34" rx="4" fill="#f4e7c3" /><path d="M110 46 v34" stroke="#c9a86a" strokeWidth="2" />
        <circle cx="110" cy="36" r="10" fill="#fff" stroke="#c9a86a" strokeWidth="2.4" /><path d="M110 28 l3 8 l-3 8 l-3 -8z" fill="#d6564a" />
        <path d="M150 74 q6 -22 14 -6 q-8 4 -14 6z" fill="#2f9a6b" /><circle cx="52" cy="64" r="9" fill="#42d6c2" opacity="0.5" />
      </svg>
      <h2>{t('speak.journal.empty.title')}</h2>
      <p>{t('speak.journal.empty')}</p>
      <button type="button" className="btn btn-go" onClick={onStart}><Mic size={16} aria-hidden /> {t('speak.journal.start')}</button>
    </div>
  )
}

function ServerJournalCard({
  entry,
  index,
  adventure,
  onNext,
  onRetry,
  retrying,
}: {
  entry: SpeakingJournalEntry
  index: number
  adventure?: SpeakingAdventure
  onNext: (a: SpeakingNextActivity) => void
  onRetry: (entryId: string) => void
  retrying: boolean
}) {
  const { t } = useI18n()
  const character = entry.character_id ? adventure?.characters.find((c) => c.id === entry.character_id) ?? null : null
  const quest = entry.quest_id
    ? adventure?.locations.flatMap((l) => l.quests).find((q) => q.id === entry.quest_id) ?? null
    : null
  const team = teamFromJournalEntry(entry)
  const fb = reviewSoFar(team, entry.learner_turns, entry.duration_seconds)
  const isWorking = entry.status === 'pending' || entry.status === 'processing'
  const questLabel = entry.mode === 'quest' ? `${t('speak.sum.mode.quest')}${quest ? ` (${quest.title})` : ''}` : t('speak.sum.mode.free')

  return (
    <li className="sk-timeline-item">
      <span className="sk-timeline-node" aria-hidden />
      <article className="sk-stack" aria-label={index === 0 ? t('speak.journal.latest') : `${entry.language_name} ${entry.level}`}>
        <div className="sk-entry sk-glass">
          {character && <CharacterPortrait avatar={character.avatar} size={76} />}
          <div>
            <h2>{index === 0 ? t('speak.journal.latest') : `${entry.language_name} (${entry.level})`}</h2>
            <p>
              {new Date(entry.finished_at).toLocaleString()} &middot; {formatDuration(entry.duration_seconds)} &middot; {entry.language_name} &middot; {entry.level}
            </p>
            <p className="sk-meta">
              {t('speak.journal.mode')}: {questLabel}
              {character ? ` · ${t('speak.sum.with', { name: character.name })}` : ''}
            </p>
            {isWorking && <p className="sk-meta" role="status">{t('speak.journal.processing')}</p>}
            {entry.status === 'failed' && <p className="sk-meta" role="status">{entry.error_message || t('speak.journal.failed')}</p>}
            {entry.status === 'failed' && entry.learner_turns > 0 && (
              <p className="sk-meta">
                <button type="button" className="btn btn-sm btn-soft" disabled={retrying} onClick={() => onRetry(entry.id)}>
                  <RefreshCw size={14} aria-hidden /> {retrying ? t('speak.journal.retrying') : t('speak.journal.retry')}
                </button>
              </p>
            )}
            {!isWorking && entry.status !== 'failed' && !fb?.available && <p className="sk-meta">{t('speak.sum.unavailable')}</p>}
          </div>
        </div>
        {isWorking && team.planned.length > 0 && <TeamStrip team={team} />}
        <ReviewBody language={{ code: entry.language_code }} fb={fb} turns={entry.turns} quest={quest} adventure={adventure} onNext={onNext} />
      </article>
    </li>
  )
}

/**
 * The Speaking Journal, laid out as an explorer's timeline. Loads the learner's persisted conversations from
 * `GET /speaking/journal` (continuing to show live four-agent review progress if an entry is still processing),
 * with a clean fallback to in-tab memory when only the legacy stream endpoint is present in unit tests.
 */
export function Journal({ onNext, onStart }: { onNext: (a: SpeakingNextActivity) => void; onStart: () => void }) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const adventure = useQuery({ queryKey: ['speaking', 'adventure'], queryFn: speaking.adventure, staleTime: 5 * 60_000 })
  const pollStartedAt = useRef<number | null>(null)
  const [retryingId, setRetryingId] = useState<string | null>(null)
  const journalQuery = useQuery({
    queryKey: ['speaking', 'journal'],
    queryFn: () => speaking.journalList({ limit: 20 }),
    retry: false,
    refetchInterval: (q) => {
      const active = q.state.data?.items.some((e) => e.status === 'pending' || e.status === 'processing')
      if (!active) {
        pollStartedAt.current = null
        return false
      }
      pollStartedAt.current ??= Date.now()
      if (Date.now() - pollStartedAt.current > MAX_JOURNAL_POLL_MS) {
        return false
      }
      return 1000
    },
  })

  const retryEntry = async (entryId: string) => {
    if (retryingId) return
    setRetryingId(entryId)
    pollStartedAt.current = Date.now()
    try {
      await speaking.retryJournal(entryId)
      await queryClient.invalidateQueries({ queryKey: ['speaking', 'journal'] })
    } finally {
      setRetryingId(null)
    }
  }

  const memoryEntry = journal.get()
  const isUnimplementedFallback =
    journalQuery.isError && journalQuery.error instanceof ApiError && journalQuery.error.status === 404

  if (journalQuery.isPending) {
    return (
      <section className="ad-journal" aria-labelledby="journal-h">
        <header className="sk-head">
          <h1 id="journal-h">{t('speak.journal.title')}</h1>
          <p>{t('speak.journal.lead')}</p>
        </header>
        <LoadingBlock rows={2} />
      </section>
    )
  }

  if (journalQuery.isError && !isUnimplementedFallback && !memoryEntry) {
    return (
      <section className="ad-journal" aria-labelledby="journal-h">
        <header className="sk-head">
          <h1 id="journal-h">{t('speak.journal.title')}</h1>
          <p>{t('speak.journal.lead')}</p>
        </header>
        <ErrorState error={journalQuery.error} onRetry={() => void journalQuery.refetch()} />
      </section>
    )
  }

  const serverItems = journalQuery.data?.items ?? []
  const useMemoryFallback = (isUnimplementedFallback || journalQuery.isError) && serverItems.length === 0

  return (
    <section className="ad-journal" aria-labelledby="journal-h">
      <header className="sk-head">
        <h1 id="journal-h">{t('speak.journal.title')}</h1>
        <p>{t('speak.journal.lead')}</p>
      </header>

      {serverItems.length > 0 ? (
        <ol className="sk-timeline">
          {serverItems.map((entry, idx) => (
            <ServerJournalCard
              key={entry.id}
              entry={entry}
              index={idx}
              adventure={adventure.data}
              onNext={onNext}
              onRetry={(id) => void retryEntry(id)}
              retrying={retryingId === entry.id}
            />
          ))}
        </ol>
      ) : useMemoryFallback && memoryEntry ? (
        <ol className="sk-timeline">
          <li className="sk-timeline-item">
            <span className="sk-timeline-node" aria-hidden />
            <article className="sk-stack" aria-label={t('speak.journal.latest')}>
              <div className="sk-entry sk-glass">
                {memoryEntry.character && <CharacterPortrait avatar={memoryEntry.character.avatar} size={76} />}
                <div>
                  <h2>{t('speak.journal.latest')}</h2>
                  <p>{new Date(memoryEntry.finishedAt).toLocaleString()} &middot; {formatDuration(memoryEntry.seconds)} &middot; {memoryEntry.languageName} &middot; {memoryEntry.level}</p>
                  <p className="sk-meta">
                    {t('speak.journal.mode')}: {memoryEntry.mode === 'quest' ? `${t('speak.sum.mode.quest')}${memoryEntry.quest ? ` (${memoryEntry.quest.title})` : ''}` : t('speak.sum.mode.free')}
                    {memoryEntry.character ? ` · ${t('speak.sum.with', { name: memoryEntry.character.name })}` : ''}
                  </p>
                  {!memoryEntry.feedback?.available && <p className="sk-meta">{t('speak.sum.unavailable')}</p>}
                </div>
              </div>
              <ReviewBody language={{ code: memoryEntry.languageCode }} fb={memoryEntry.feedback} turns={memoryEntry.turns} quest={memoryEntry.quest} adventure={adventure.data} onNext={onNext} />
            </article>
          </li>
        </ol>
      ) : (
        <JournalEmpty onStart={onStart} />
      )}

      <p className="sk-meta">{useMemoryFallback ? t('speak.journal.note') : t('speak.journal.savedNote')}</p>
    </section>
  )
}
