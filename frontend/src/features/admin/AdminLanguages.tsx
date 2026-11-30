import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { admin } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import type { AdminLanguage } from '../../api/types'
import { ErrorState, LoadingBlock, useToast } from '../../ui/primitives'
import { STATE_LABEL, useCatalog, type LanguageStatus } from './adminData'
import { LanguageTag } from './flags'

const FLAGS = [
  ['is_active', 'Active'],
  ['is_interface_language', 'Interface language'],
  ['is_learning_language', 'Available to learn'],
] as const

export default function AdminLanguages() {
  const qc = useQueryClient()
  const toast = useToast()
  const catalog = useCatalog()
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'learning' | 'interface' | 'missing'>('all')

  const toggle = async (lang: AdminLanguage, field: (typeof FLAGS)[number][0]) => {
    setError(null)
    try {
      await admin.updateLanguage(lang.code, { [field]: !lang[field] })
      void qc.invalidateQueries({ queryKey: ['admin', 'languages'] })
      void qc.invalidateQueries({ queryKey: ['languages'] })
      toast.show(`${lang.name} updated`)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not update the language.')
    }
  }

  const all = catalog.status
  const learning = all.filter((s) => s.language.is_learning_language)
  const missing = learning.filter((s) => s.state === 'none' || s.state === 'draft')
  const shown = all.filter((s) => (filter === 'learning' ? s.language.is_learning_language : filter === 'interface' ? s.language.is_interface_language : filter === 'missing' ? missing.includes(s) : true))

  return (
    <div className="ap-stack">
      <header className="ap-page-head">
        <div>
          <h1>Languages</h1>
          <p>Interface languages translate the app; learning languages are the ones people can study. English is protected because the interface depends on it.</p>
        </div>
      </header>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {catalog.languages.isPending && <LoadingBlock rows={3} />}
      {catalog.isError && <ErrorState error={catalog.error} onRetry={() => void catalog.languages.refetch()} />}
      {catalog.languages.data && (
        <>
          <section className="ap-ribbon" aria-label="Language summary">
            <div className="ap-stat"><strong>{all.length}</strong><span className="ap-stat-label">Languages</span></div>
            <div className="ap-stat"><strong>{learning.length}</strong><span className="ap-stat-label">Available to learn</span></div>
            <div className="ap-stat"><strong>{learning.filter((s) => s.state === 'complete' || s.state === 'partial').length}</strong><span className="ap-stat-label">With a published course</span></div>
            <div className="ap-stat"><strong>{missing.length}</strong><span className="ap-stat-label">Missing or draft content</span>
              <small>{missing.length ? missing.map((m) => m.language.name).join(', ') : 'Every learning language is published'}</small></div>
          </section>
          <div className="ap-tabs" role="group" aria-label="Filter languages">
            {([['all', 'All'], ['learning', 'Available to learn'], ['interface', 'Interface'], ['missing', 'Needs content']] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={filter === k} className={`ap-tab ${filter === k ? 'is-active' : ''}`} onClick={() => setFilter(k)}>{l}</button>
            ))}
          </div>
          <ul className="ap-lang-cards">
            {shown.map((s) => <LanguageCard key={s.language.code} s={s} loading={catalog.loadingTrees} onToggle={toggle} />)}
            {shown.length === 0 && <li className="muted">No languages match.</li>}
          </ul>
        </>
      )}
    </div>
  )
}

function LanguageCard({ s, loading, onToggle }: { s: LanguageStatus; loading: boolean; onToggle: (l: AdminLanguage, f: (typeof FLAGS)[number][0]) => void }) {
  const l = s.language
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
  return (
    <li className="ap-lang-card">
      <div className="ap-lang-head">
        <LanguageTag code={l.code} name={l.name} all height={20} />
        <span className="muted small">{l.native_name} - {l.code}</span>
        <span className={`ap-state is-${s.state}`}>{STATE_LABEL[s.state]}</span>
      </div>
      <p className="ap-roles">
        {l.is_interface_language && <span className="chip chip-sky">Interface</span>}
        {l.is_learning_language && <span className="chip chip-green">Learning</span>}
        {!l.is_active && <span className="chip chip-coral">Switched off</span>}
        <span className="muted small">{l.interface_users} interface users, {l.learning_users} learners</span>
      </p>
      {l.is_learning_language && (
        loading ? <p className="muted small">Loading course data...</p> : s.courses.length === 0 ? (
          <p className="ap-missing">No course exists for this language yet. Add content before learners can study it.</p>
        ) : (
          <dl className="ap-completeness">
            <div><dt>Course</dt><dd>{s.courses.map((c) => `${c.title} (${c.is_published ? 'published' : 'draft'})`).join(', ')}</dd></div>
            <div><dt>Units</dt><dd>{s.unitsPublished}/{s.unitsTotal} published<span className="ap-bar"><span style={{ width: `${pct(s.unitsPublished, s.unitsTotal)}%` }} /></span></dd></div>
            <div><dt>Questions</dt><dd>{s.questionsPublished}/{s.questionsTotal} published<span className="ap-bar"><span style={{ width: `${pct(s.questionsPublished, s.questionsTotal)}%` }} /></span></dd></div>
            <div><dt>Vocabulary</dt><dd>{s.vocabulary} words</dd></div>
          </dl>
        )
      )}
      <div className="ap-toggles">
        {FLAGS.map(([field, label]) => (
          <label key={field} className="check">
            <input type="checkbox" checked={l[field]} onChange={() => onToggle(l, field)} />
            <span><span className="sr-only">{l.name}: </span>{label}</span>
          </label>
        ))}
      </div>
    </li>
  )
}
