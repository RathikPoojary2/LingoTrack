import { useMemo, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { admin } from '../../api/endpoints'
import { ErrorState, LoadingBlock } from '../../ui/primitives'
import { useCatalog } from './adminData'
import { LanguageTag } from './flags'

/**
 * Vocabulary workspace. The backend lists vocabulary per unit (there is no global vocabulary search endpoint), so the page loads the
 * units of the chosen language and searches the loaded words on the client. Publication is a property of the unit, shown beside each word.
 */
export default function AdminVocabulary() {
  const catalog = useCatalog()
  const learning = (catalog.languages.data ?? []).filter((l) => l.is_learning_language)
  const [language, setLanguage] = useState('')
  const [status, setStatus] = useState('')
  const [text, setText] = useState('')
  const chosen = language || learning.find((l) => catalog.trees.some((t) => t.language_code === l.code))?.code || ''

  const units = useMemo(
    () => catalog.trees.filter((t) => t.language_code === chosen).flatMap((t) => t.sections.flatMap((s) => s.units.map((u) => ({ unit: u, course: t })))),
    [catalog.trees, chosen],
  )
  const results = useQueries({ queries: units.map(({ unit }) => ({ queryKey: ['admin', 'vocabulary', unit.id], queryFn: () => admin.vocabulary(unit.id) })) })
  const loading = results.some((r) => r.isPending)

  const words = useMemo(() => {
    const t = text.trim().toLowerCase()
    return units.flatMap(({ unit, course }, i) => (results[i].data ?? []).map((w) => ({ w, unit, course })))
      .filter((r) => (!status || (status === 'published') === r.unit.is_published)
        && (!t || r.w.word.toLowerCase().includes(t) || Object.values(r.w.meanings).some((m) => m.toLowerCase().includes(t))))
  }, [units, results, text, status])

  const name = learning.find((l) => l.code === chosen)?.name ?? chosen
  return (
    <div className="ap-stack">
      <header className="ap-page-head">
        <div><h1>Vocabulary</h1><p>Words and their meanings per interface language. Add words from a course's unit page.</p></div>
        {chosen && <LanguageTag code={chosen} name={name} all height={22} />}
      </header>
      <div className="ap-toolbar">
        <div className="field grow"><label htmlFor="vq">Search word or meaning</label><input id="vq" className="input" value={text} onChange={(e) => setText(e.target.value)} /></div>
        <div className="field"><label htmlFor="vl">Language</label>
          <select id="vl" className="select" value={chosen} onChange={(e) => setLanguage(e.target.value)}>
            {learning.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
          </select></div>
        <div className="field"><label htmlFor="vs">Unit status</label>
          <select id="vs" className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option><option value="published">Published</option><option value="draft">Draft</option>
          </select></div>
      </div>
      {catalog.isError && <ErrorState error={catalog.error} onRetry={() => void catalog.courses.refetch()} />}
      {(catalog.courses.isPending || catalog.loadingTrees || loading) && <LoadingBlock rows={3} />}
      {chosen && units.length === 0 && !catalog.loadingTrees && <p className="ap-missing">{name} has no course content yet, so there is no vocabulary to show.</p>}
      {units.length > 0 && !loading && (
        <section className="ap-panel">
          <p className="muted small">{words.length} words in {units.length} units</p>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Vocabulary (scrollable)">
            <table className="table">
              <thead><tr><th>Word</th><th>Pronunciation</th><th>Meanings</th><th>Unit</th><th>Status</th></tr></thead>
              <tbody>
                {words.map(({ w, unit }) => (
                  <tr key={w.id}>
                    <td lang={chosen}><strong>{w.word}</strong></td>
                    <td>{w.pronunciation ?? '-'}</td>
                    <td>{Object.entries(w.meanings).map(([l, m]) => <span key={l} className="ap-meaning"><b>{l}</b> {m}</span>)}</td>
                    <td>{unit.title}</td>
                    <td><span className={`chip ${unit.is_published ? 'chip-green' : ''}`}>{unit.is_published ? 'Published' : 'Draft'}</span></td>
                  </tr>
                ))}
                {words.length === 0 && <tr><td colSpan={5} className="muted">No words match.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
