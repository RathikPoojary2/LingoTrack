import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { vocabulary } from '../../api/endpoints'
import type { MasteryStatus } from '../../api/types'
import { useI18n } from '../../i18n/i18n'
import { SpeakButton } from '../exercises/SpeakButton'
import { EmptyState, ErrorState, LoadingBlock, WorldHead } from '../../ui/primitives'
import { wordIcon } from '../../ui/scenes'
import { useLearningLanguage } from '../shared/useLearningLanguage'
import { StatusChip } from './Revision'

const PAGE = 20
const TABS: { key: MasteryStatus | 'all'; label: 'common.all' | 'status.mastered' | 'status.learning' | 'status.needs_review' }[] = [
  { key: 'all', label: 'common.all' },
  { key: 'mastered', label: 'status.mastered' },
  { key: 'learning', label: 'status.learning' },
  { key: 'needs_review', label: 'status.needs_review' },
]

export default function Vocabulary() {
  const { t, locale } = useI18n()
  const lang = useLearningLanguage()
  const [text, setText] = useState('')
  const [hideMeanings, setHideMeanings] = useState(false)
  const [revealed, setRevealed] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<MasteryStatus | 'all'>('all')
  const [offset, setOffset] = useState(0)

  useEffect(() => {
    const id = setTimeout(() => { setQ(text.trim()); setOffset(0) }, 300)
    return () => clearTimeout(id)
  }, [text])

  const query = useQuery({
    queryKey: ['vocabulary', q, status, offset],
    queryFn: () => vocabulary.list({ q: q || undefined, status: status === 'all' ? undefined : status, limit: PAGE, offset }),
    placeholderData: keepPreviousData,
  })

  return (
    <div className="stack">
      <WorldHead kind="library">
        <div className="row between">
        <div>
          <h1>{t('vocab.title')}</h1>
          <p className="lead">{t('vocab.lead')}</p>
        </div>
        {query.data && <span className="burst" aria-label={t('vocab.collected', { n: query.data.total })}><span>{query.data.total}<br /><small>{t('vocab.title')}</small></span></span>}
        </div>
      </WorldHead>
      <div className="panel toolbar">
        <div className="field grow">
          <label htmlFor="vq">{t('vocab.search')}</label>
          <div className="input-icon"><Search size={18} aria-hidden /><input id="vq" className="input" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('vocab.type')} /></div>
        </div>
        <label className="check"><input type="checkbox" checked={hideMeanings} onChange={(e) => { setHideMeanings(e.target.checked); setRevealed(new Set()) }} /> {t('vocab.hideMeanings')}</label>
        <div className="tabs" role="tablist" aria-label={t('vocab.filter')}>
          {TABS.map((tab) => (
            <button key={tab.key} type="button" role="tab" aria-selected={status === tab.key} className={`tab ${status === tab.key ? 'is-active' : ''}`} onClick={() => { setStatus(tab.key); setOffset(0) }}>
              {t(tab.label)}
            </button>
          ))}
        </div>
      </div>

      {query.isPending && <LoadingBlock rows={4} />}
      {query.isError && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}
      {query.data && (
        query.data.items.length === 0 ? (
          <EmptyState title={q || status !== 'all' ? t('vocab.noMatch') : t('vocab.none')} action={!q && status === 'all' ? <Link className="btn btn-go" to="/app/learn">{t('revision.startUnit')}</Link> : undefined}>
            {q || status !== 'all' ? t('vocab.noMatch.text') : t('vocab.none.text')}
          </EmptyState>
        ) : (
          <>
            <ul className="vocab-grid">
              {query.data.items.map((w, i) => {
                const Icon = wordIcon(w.meaning ?? '') ?? wordIcon(w.word)
                return (
                  <motion.li key={w.id} className={`card vocab-card is-${w.status}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.02, 0.3) }}>
                    {Icon && <span className="word-art-sm" aria-hidden><Icon size={26} /></span>}
                    <div className="grow">
                      <strong className="vocab-word" lang={lang}>{w.word}</strong>
                      {w.pronunciation && <span className="muted small"> /{w.pronunciation}/</span>}
                      {hideMeanings && !revealed.has(w.id) ? (
                        <button type="button" className="btn btn-soft btn-sm reveal-btn" onClick={() => setRevealed((r) => new Set(r).add(w.id))}>{t('vocab.reveal')}</button>
                      ) : (
                        <div className="muted">{w.meaning}{w.is_fallback && <span className="chip chip-sky">{t('lesson.fallbackMeaning')}</span>}</div>
                      )}
                      <div className="vocab-meta"><StatusChip status={w.status} />{w.last_reviewed_at && <span className="small muted">{t('vocab.reviewed', { date: new Date(w.last_reviewed_at).toLocaleDateString(locale) })}</span>}</div>
                    </div>
                    <SpeakButton text={w.word} lang={lang} audioRef={w.audio_ref} />
                  </motion.li>
                )
              })}
            </ul>
            <nav className="pager" aria-label="Pages">
              <button type="button" className="btn btn-soft btn-sm" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - PAGE))}><ChevronLeft size={18} aria-hidden /> {t('common.previous')}</button>
              <span className="muted small">{t('common.of', { from: offset + 1, to: Math.min(offset + PAGE, query.data.total), total: query.data.total })}</span>
              <button type="button" className="btn btn-soft btn-sm" disabled={offset + PAGE >= query.data.total} onClick={() => setOffset((o) => o + PAGE)}>{t('common.next')} <ChevronRight size={18} aria-hidden /></button>
            </nav>
          </>
        )
      )}
    </div>
  )
}
