import { useState } from 'react'
import type { LanguageOut } from '../../api/types'
import { useI18n } from '../../i18n/i18n'
import { LANGUAGE_GEO, LanguageFlag } from '../../ui/flags'
import { canLearn, isLearningCandidate, matchesFilter, matchesQuery, type LanguageFilter } from './languageMeta'

const LANGUAGE_HAS_FLAG = (code: string) => code in LANGUAGE_GEO

interface Props {
  languages: LanguageOut[]
  interfaceCode: string | null
  learningCode: string | null
  onInterface?: (code: string) => void
  onLearning?: (code: string) => void
}

/** What a language can honestly do today: lessons (or not yet) and voice chat as Google documents it (never "tested"). */
export function Badges({ l }: { l: LanguageOut }) {
  const { t } = useI18n()
  if (l.learning_status === undefined) return null
  const soon = l.learning_status === 'coming_soon'
  const voice = l.speaking_status === 'documented'
  return (
    <span className="lang-badges">
      <span className={`lang-badge ${soon ? 'is-soon' : 'is-ready'}`} title={soon ? t('lang.badge.soon.title') : undefined}>{soon ? t('lang.badge.soon') : t('lang.badge.ready')}</span>
      {l.speaking_status !== undefined && (
        <span className={`lang-badge ${voice ? 'is-voice' : 'is-novoice'}`} title={voice ? t('lang.badge.voice.title') : t('lang.badge.noVoice.title')}>
          {voice ? t('lang.badge.voice') : t('lang.badge.noVoice')}
        </span>
      )}
    </span>
  )
}

function Option({ l, selected, disabled, title, onPick }: { l: LanguageOut; selected: boolean; disabled: boolean; title?: string; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={selected} disabled={disabled} className={`lang-option ${selected ? 'is-selected' : ''}`} onClick={onPick} title={title}>
      <span className="lang-flag" aria-hidden>{LANGUAGE_HAS_FLAG(l.code) ? <LanguageFlag code={l.code} height={22} /> : l.code.toUpperCase()}</span>
      <span className="lang-names">
        <strong>{l.name}</strong>
        <span className="muted small" lang={l.locale ?? l.code} dir={l.text_direction ?? 'ltr'}> {l.native_name !== l.name ? l.native_name : ''}</span>
        <Badges l={l} />
      </span>
    </button>
  )
}

const FILTERS: { id: LanguageFilter; key: 'onboarding.filter.all' | 'onboarding.filter.indian' | 'onboarding.filter.international' | 'onboarding.filter.ready' }[] = [
  { id: 'all', key: 'onboarding.filter.all' },
  { id: 'indian', key: 'onboarding.filter.indian' },
  { id: 'international', key: 'onboarding.filter.international' },
  { id: 'ready', key: 'onboarding.filter.ready' },
]

/**
 * Two radio lists. The language chosen on one side is disabled on the other: the same language can never be both the
 * interface and the learning language. The server enforces this too; this only avoids a pointless round trip.
 * The learning list can be searched and filtered; a language whose lessons are not ready is listed but cannot be chosen.
 */
export function LanguagePicker({ languages, interfaceCode, learningCode, onInterface, onLearning }: Props) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<LanguageFilter>('all')
  const interfaceOptions = languages.filter((l) => l.is_interface_language)
  const learningOptions = languages.filter(isLearningCandidate)
  const shown = learningOptions.filter((l) => matchesFilter(l, filter) && matchesQuery(l, query))
  return (
    <div className="grid-2">
      {onInterface && (
        <fieldset className="lang-group">
          <legend>{t('onboarding.iSpeak')}</legend>
          <div className="lang-list" role="radiogroup" aria-label={t('onboarding.interfaceLanguage')}>
            {interfaceOptions.map((l) => (
              <Option key={l.code} l={l} selected={l.code === interfaceCode} disabled={l.code === learningCode} title={l.code === learningCode ? t('onboarding.disabledLearning') : undefined} onPick={() => onInterface(l.code)} />
            ))}
          </div>
        </fieldset>
      )}
      {onLearning && (
        <fieldset className="lang-group">
          <legend>{t('onboarding.iLearn')}</legend>
          <div className="lang-tools">
            <input type="search" className="lang-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('onboarding.search')} aria-label={t('onboarding.search')} />
            <div className="lang-filters" role="group" aria-label={t('onboarding.filter')}>
              {FILTERS.map((f) => (
                <button key={f.id} type="button" className={`lang-chip ${filter === f.id ? 'is-on' : ''}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{t(f.key)}</button>
              ))}
            </div>
          </div>
          <div className="lang-list" role="radiogroup" aria-label={t('onboarding.learningLanguage')}>
            {shown.map((l) => (
              <Option
                key={l.code} l={l} selected={l.code === learningCode}
                disabled={l.code === interfaceCode || !canLearn(l)}
                title={l.code === interfaceCode ? t('onboarding.disabledInterface') : !canLearn(l) ? t('lang.badge.soon.title') : undefined}
                onPick={() => onLearning(l.code)}
              />
            ))}
            {shown.length === 0 && <p className="muted" role="status">{t('onboarding.noMatch')}</p>}
          </div>
        </fieldset>
      )}
    </div>
  )
}
