import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Check, Save, Search } from 'lucide-react'
import { languages, onboarding, settings } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import type { LanguageOut, SettingsOut } from '../../api/types'
import { useI18n } from '../../i18n/i18n'
import { LANGUAGE_GEO, LanguageFlag } from '../../ui/flags'
import { QueryView, useToast } from '../../ui/primitives'
import { Badges } from '../onboarding/LanguagePicker'
import { canLearn, isLearningCandidate, matchesFilter, matchesQuery, type LanguageFilter } from '../onboarding/languageMeta'
import { LanguageArt } from './LanguageArt'
import { regionOf, SCRIPT_NAME } from './languageMeta'
import '../../styles/languages.css'

const FILTERS: { id: LanguageFilter; key: 'onboarding.filter.all' | 'onboarding.filter.indian' | 'onboarding.filter.international' | 'onboarding.filter.ready' }[] = [
  { id: 'all', key: 'onboarding.filter.all' },
  { id: 'indian', key: 'onboarding.filter.indian' },
  { id: 'international', key: 'onboarding.filter.international' },
  { id: 'ready', key: 'onboarding.filter.ready' },
]

/**
 * The Languages page: a gallery of destinations. The language you speak is a swipeable strip; the language you learn is the main gallery with
 * live search and All / Indian / International filters, and choosing a card opens a larger preview. Nothing changes until "Save languages",
 * which sends exactly what the page always sent (PUT /onboarding/languages with the two language codes and no level), so the server's
 * validation and every learner's progress, XP and vocabulary are untouched. The list of languages comes only from GET /languages.
 */
export default function Languages() {
  const { t } = useI18n()
  const q = useQuery({ queryKey: ['settings'], queryFn: settings.get })
  return (
    <div className="stack lg-page">
      <header className="lg-head">
        <h1>{t('languages.title')}</h1>
        <p>{t('languages.lead')}</p>
      </header>
      <QueryView query={q} rows={4}>{(s) => <LanguagesView s={s} />}</QueryView>
    </div>
  )
}

function Tile({ l, selected, disabled, title, onPick }: { l: LanguageOut; selected: boolean; disabled: boolean; title?: string; onPick: () => void }) {
  const reduce = useReducedMotion()
  return (
    <motion.button
      type="button" role="radio" aria-checked={selected} disabled={disabled} title={title} onClick={onPick}
      className={`lg-tile ${selected ? 'is-selected' : ''}`}
      whileHover={reduce || disabled ? undefined : { y: -3 }} whileTap={reduce || disabled ? undefined : { scale: 0.97 }}
    >
      <LanguageArt code={l.code} native={l.native_name} className="lg-tile-art" />
      <span className="lg-tile-body">
        <span className="lg-tile-top">
          {l.code in LANGUAGE_GEO && <LanguageFlag code={l.code} height={14} />}
          <strong>{l.name}</strong>
          {selected && <Check size={15} aria-hidden />}
        </span>
        {l.native_name !== l.name && <span className="lg-native" lang={l.locale ?? l.code} dir={l.text_direction ?? 'ltr'}>{l.native_name}</span>}
      </span>
    </motion.button>
  )
}

function Card({ l, selected, current, disabled, title, onPick }: { l: LanguageOut; selected: boolean; current: boolean; disabled: boolean; title?: string; onPick: () => void }) {
  const { t } = useI18n()
  const reduce = useReducedMotion()
  const region = regionOf(l.code)
  return (
    <motion.button
      type="button" role="radio" aria-checked={selected} disabled={disabled} title={title} onClick={onPick}
      className={`lg-card ${selected ? 'is-selected' : ''}`}
      layout={!reduce} whileHover={reduce || disabled ? undefined : { y: -5 }} whileTap={reduce || disabled ? undefined : { scale: 0.98 }}
      transition={{ type: 'spring', stiffness: 380, damping: 30 }}
    >
      <span className="lg-card-art">
        <LanguageArt code={l.code} native={l.native_name} />
        <span className="lg-card-flag">{l.code in LANGUAGE_GEO && <LanguageFlag code={l.code} height={18} />}</span>
        {current && <span className="lg-pill">{t('langs.current')}</span>}
      </span>
      <span className="lg-card-body">
        <strong className="lg-name">{l.name}</strong>
        {l.native_name !== l.name && <span className="lg-native" lang={l.locale ?? l.code} dir={l.text_direction ?? 'ltr'}>{l.native_name}</span>}
        {region && <span className="lg-region">{region}</span>}
        <Badges l={l} />
        <span className="lg-cta">{selected ? <><Check size={15} aria-hidden /> {t('langs.selected')}</> : t('langs.choose')}</span>
      </span>
    </motion.button>
  )
}

function Preview({ l }: { l: LanguageOut }) {
  const { t } = useI18n()
  const reduce = useReducedMotion()
  const script = SCRIPT_NAME[l.code]
  const region = regionOf(l.code)
  const ready = canLearn(l)
  const voice = l.speaking_status === 'documented'
  return (
    <motion.section
      key={l.code} className="lg-preview" aria-live="polite" aria-label={l.name}
      initial={reduce ? false : { opacity: 0, y: 14, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={reduce ? undefined : { opacity: 0, y: -8 }}
      transition={{ duration: 0.28 }}
    >
      <LanguageArt code={l.code} native={l.native_name} className="lg-preview-art" />
      <div className="lg-preview-body">
        <p className="sk-kicker">{t('langs.preview.kicker')}</p>
        <h2>{l.name}{l.native_name !== l.name && <> <span className="lg-native" lang={l.locale ?? l.code} dir={l.text_direction ?? 'ltr'}>{l.native_name}</span></>}</h2>
        <p>{script ? t('langs.intro', { name: l.name, script }) : ''}{region ? ` ${t('langs.region', { places: region })}` : ''}</p>
        <ul className="lg-facts">
          <li className={ready ? 'is-yes' : 'is-no'}>{ready ? t('langs.content.ready') : t('langs.content.soon')}</li>
          {l.speaking_status !== undefined && <li className={voice ? 'is-yes' : 'is-no'}>{voice ? t('langs.speaking.yes') : t('langs.speaking.no')}</li>}
          {ready && <li className="is-yes">{t('langs.path')}</li>}
          <li>{t('settings.languages.note')}</li>
        </ul>
      </div>
    </motion.section>
  )
}

function LanguagesView({ s }: { s: SettingsOut }) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const toast = useToast()
  const langs = useQuery({ queryKey: ['languages'], queryFn: languages.list, staleTime: 5 * 60_000 })
  const [iface, setIface] = useState(s.interface_language.code)
  const [learning, setLearning] = useState(s.learning_language.code)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<LanguageFilter>('all')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setIface(s.interface_language.code)
    setLearning(s.learning_language.code)
  }, [s])

  const all = useMemo(() => langs.data ?? [], [langs.data])
  const interfaceOptions = useMemo(() => all.filter((l) => l.is_interface_language), [all])
  const learningOptions = useMemo(() => all.filter(isLearningCandidate), [all])
  // The language you speak cannot also be the one you learn, so it drops to the end of the gallery (the cards animate into place);
  // every other card keeps the catalogue order.
  const shown = learningOptions
    .filter((l) => matchesFilter(l, filter) && matchesQuery(l, query))
    .sort((a, b) => Number(a.code === iface) - Number(b.code === iface))
  const chosen = all.find((l) => l.code === learning)
  const changed = iface !== s.interface_language.code || learning !== s.learning_language.code

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await onboarding.changeLanguages({ interface_language: iface, learning_language: learning })
      // Language changes affect the path, dashboard, practice and the translated interface: refetch everything.
      await qc.invalidateQueries()
      toast.show(t('settings.languagesSaved'))
    } catch (e) {
      setError(e instanceof ApiError ? (e.fields.learning_language ?? e.message) : t('settings.couldNotSave'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="stack">
      <section className="lg-section" aria-labelledby="lg-speak">
        <h2 id="lg-speak">{t('onboarding.iSpeak')}</h2>
        <div className="lg-strip" role="radiogroup" aria-label={t('onboarding.interfaceLanguage')}>
          {interfaceOptions.map((l) => (
            <Tile
              key={l.code} l={l} selected={l.code === iface} disabled={l.code === learning}
              title={l.code === learning ? t('onboarding.disabledLearning') : undefined} onPick={() => setIface(l.code)}
            />
          ))}
        </div>
      </section>

      <section className="lg-section" aria-labelledby="lg-learn">
        <h2 id="lg-learn">{t('onboarding.iLearn')}</h2>
        <div className="lg-tools">
          <label className="lg-search">
            <Search size={16} aria-hidden />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('onboarding.search')} aria-label={t('onboarding.search')} />
          </label>
          <div className="lg-filters" role="group" aria-label={t('onboarding.filter')}>
            {FILTERS.map((f) => (
              <button key={f.id} type="button" className={`lg-chip ${filter === f.id ? 'is-on' : ''}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{t(f.key)}</button>
            ))}
          </div>
        </div>

        <div className="lg-grid" role="radiogroup" aria-label={t('onboarding.learningLanguage')}>
          {shown.map((l) => (
            <Card
              key={l.code} l={l} selected={l.code === learning} current={l.code === s.learning_language.code}
              disabled={l.code === iface || !canLearn(l)}
              title={l.code === iface ? t('onboarding.disabledInterface') : !canLearn(l) ? t('lang.badge.soon.title') : undefined}
              onPick={() => setLearning(l.code)}
            />
          ))}
        </div>
        {shown.length === 0 && <p className="lg-empty" role="status">{t('onboarding.noMatch')}</p>}
      </section>

      <AnimatePresence mode="wait">{chosen && <Preview key={chosen.code} l={chosen} />}</AnimatePresence>
      {!chosen && <p className="lg-empty">{t('langs.pickHint')}</p>}

      {error && <div className="notice notice-error" role="alert">{error}</div>}
      <div className="lg-confirm">
        <button type="button" className="btn btn-go" disabled={!changed || saving} onClick={() => void save()}>
          <Save size={18} aria-hidden /> {saving ? t('common.saving') : t('settings.saveLanguages')}
        </button>
      </div>
    </div>
  )
}
