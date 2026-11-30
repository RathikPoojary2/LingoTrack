import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { admin } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import { ErrorState, LoadingBlock, useToast } from '../../ui/primitives'
import { useCatalog } from './adminData'
import { LanguageTag } from './flags'

/** Every unit across all courses in one filterable list, with the same publish and pass-threshold controls as the course view. */
export default function AdminUnits() {
  const qc = useQueryClient()
  const toast = useToast()
  const catalog = useCatalog()
  const [language, setLanguage] = useState('')
  const [status, setStatus] = useState('')
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})

  const rows = useMemo(() => {
    const t = text.trim().toLowerCase()
    return catalog.trees.flatMap((tree) => tree.sections.flatMap((s) => s.units.map((u) => ({ tree, section: s, unit: u }))))
      .filter((r) => (!language || r.tree.language_code === language)
        && (!status || (status === 'published') === r.unit.is_published)
        && (!t || r.unit.title.toLowerCase().includes(t)))
  }, [catalog.trees, language, status, text])

  const save = async (id: string, body: Record<string, unknown>, ok: string) => {
    setError(null)
    try {
      await admin.updateUnit(id, body)
      void qc.invalidateQueries({ queryKey: ['admin'] })
      toast.show(ok)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save.')
    }
  }

  const nameOf = (code: string) => catalog.languages.data?.find((l) => l.code === code)?.name ?? code
  return (
    <div className="ap-stack">
      <header className="ap-page-head">
        <div><h1>Units</h1><p>All units of all courses. Open a course to add units or words.</p></div>
        <Link className="btn btn-soft btn-sm" to="/admin/courses">Open courses</Link>
      </header>
      <div className="ap-toolbar">
        <div className="field grow"><label htmlFor="un-q">Search units</label><input id="un-q" className="input" value={text} onChange={(e) => setText(e.target.value)} /></div>
        <div className="field"><label htmlFor="un-l">Language</label>
          <select id="un-l" className="select" value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="">All languages</option>
            {(catalog.languages.data ?? []).filter((l) => l.is_learning_language).map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
          </select></div>
        <div className="field"><label htmlFor="un-s">Status</label>
          <select id="un-s" className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option><option value="published">Published</option><option value="draft">Draft</option>
          </select></div>
      </div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {(catalog.courses.isPending || catalog.loadingTrees) && <LoadingBlock rows={3} />}
      {catalog.isError && <ErrorState error={catalog.error} onRetry={() => void catalog.courses.refetch()} />}
      {!catalog.loadingTrees && (
        <section className="ap-panel">
          <p className="muted small">{rows.length} units</p>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Units (scrollable)">
            <table className="table">
              <thead><tr><th>Language</th><th>Unit</th><th>Section</th><th>Questions</th><th>Pass %</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {rows.map(({ tree, section, unit }) => {
                  const pass = drafts[unit.id] ?? String(unit.pass_threshold_percent)
                  const n = Number(pass)
                  const valid = Number.isInteger(n) && n >= 1 && n <= 100
                  return (
                    <tr key={unit.id}>
                      <td><LanguageTag code={tree.language_code} name={nameOf(tree.language_code)} /></td>
                      <td>{unit.title}</td>
                      <td>{section.title}</td>
                      <td>{unit.questions_published}/{unit.questions_total}</td>
                      <td>
                        <label className="sr-only" htmlFor={`up-${unit.id}`}>Pass threshold for {unit.title}</label>
                        <input id={`up-${unit.id}`} className="input input-narrow" inputMode="numeric" value={pass} aria-invalid={!valid} onChange={(e) => setDrafts((d) => ({ ...d, [unit.id]: e.target.value }))} />
                      </td>
                      <td><span className={`chip ${unit.is_published ? 'chip-green' : ''}`}>{unit.is_published ? 'Published' : 'Draft'}</span></td>
                      <td className="row">
                        <button type="button" className="btn btn-sm btn-soft" disabled={!valid || n === unit.pass_threshold_percent} onClick={() => void save(unit.id, { pass_threshold_percent: n }, 'Pass threshold saved')}>Save %</button>
                        <button type="button" className="btn btn-sm btn-soft" onClick={() => void save(unit.id, { is_published: !unit.is_published }, unit.is_published ? 'Unit unpublished' : 'Unit published')}>{unit.is_published ? 'Unpublish' : 'Publish'}</button>
                      </td>
                    </tr>
                  )
                })}
                {rows.length === 0 && <tr><td colSpan={7} className="muted">No units match.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
