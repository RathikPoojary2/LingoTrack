import { useQuery } from '@tanstack/react-query'
import { Mic } from 'lucide-react'
import { speaking } from '../../api/endpoints'
import type { SpeakingNextActivity } from '../../api/types'
import { useI18n } from '../../i18n/i18n'
import { CharacterPortrait } from './CharacterPortrait'
import { journal } from './journalStore'
import { formatDuration, ReviewBody } from './SpeakSummary'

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

/**
 * The Speaking Journal, laid out as an explorer's timeline. The server stores no speaking history (by design, and a saved history needs storage
 * that has not been approved), so the timeline holds only the latest finished conversation of this browser tab, and says so. Nothing is invented.
 */
export function Journal({ onNext, onStart }: { onNext: (a: SpeakingNextActivity) => void; onStart: () => void }) {
  const { t } = useI18n()
  const entry = journal.get()
  const adventure = useQuery({ queryKey: ['speaking', 'adventure'], queryFn: speaking.adventure, staleTime: 5 * 60_000 })
  return (
    <section className="ad-journal" aria-labelledby="journal-h">
      <header className="sk-head">
        <h1 id="journal-h">{t('speak.journal.title')}</h1>
        <p>{t('speak.journal.lead')}</p>
      </header>

      {!entry ? (
        <JournalEmpty onStart={onStart} />
      ) : (
        <ol className="sk-timeline">
          <li className="sk-timeline-item">
            <span className="sk-timeline-node" aria-hidden />
            <article className="sk-stack" aria-label={t('speak.journal.latest')}>
              <div className="sk-entry sk-glass">
                {entry.character && <CharacterPortrait avatar={entry.character.avatar} size={76} />}
                <div>
                  <h2>{t('speak.journal.latest')}</h2>
                  <p>{new Date(entry.finishedAt).toLocaleString()} &middot; {formatDuration(entry.seconds)} &middot; {entry.languageName} &middot; {entry.level}</p>
                  <p className="sk-meta">
                    {t('speak.journal.mode')}: {entry.mode === 'quest' ? `${t('speak.sum.mode.quest')}${entry.quest ? ` (${entry.quest.title})` : ''}` : t('speak.sum.mode.free')}
                    {entry.character ? ` · ${t('speak.sum.with', { name: entry.character.name })}` : ''}
                  </p>
                  {!entry.feedback?.available && <p className="sk-meta">{t('speak.sum.unavailable')}</p>}
                </div>
              </div>
              <ReviewBody language={{ code: entry.languageCode }} fb={entry.feedback} turns={entry.turns} quest={entry.quest} adventure={adventure.data} onNext={onNext} />
            </article>
          </li>
        </ol>
      )}
      <p className="sk-meta">{t('speak.journal.note')}</p>
    </section>
  )
}
