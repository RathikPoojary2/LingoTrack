import { Fragment, useEffect, useMemo, useState } from 'react'
import { keepPreviousData, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { admin } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import type { AdminQuestion } from '../../api/types'
import { ErrorState, LoadingBlock, useToast } from '../../ui/primitives'
import { useCatalog } from './adminData'
import { LanguageTag } from './flags'

const PAGE = 25
const TYPES = ['multiple_choice', 'image_selection', 'listening', 'drag_drop', 'sentence_ordering', 'fill_blank', 'matching']

/**
 * Question workspace. The API filters by one unit at a time, so choosing a language (without a unit) loads that language's units
 * and merges them; choosing a unit uses the server filter directly. Drafts are marked in the status column and by a dashed row.
 */
export default function AdminQuestions() {
  const qc = useQueryClient()
  const toast = useToast()
  const catalog = useCatalog()
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [language, setLanguage] = useState('')
  const [unit, setUnit] = useState('')
  const [type, setType] = useState('')
  const [published, setPublished] = useState('')
  const [challenge, setChallenge] = useState('')
  const [offset, setOffset] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const id = setTimeout(() => { setQ(text.trim()); setOffset(0) }, 300)
    return () => clearTimeout(id)
  }, [text])

  const unitInfo = useMemo(() => {
    const map = new Map<string, { title: string; language: string; slug: string }>()
    for (const t of catalog.trees) for (const s of t.sections) for (const u of s.units) map.set(u.id, { title: u.title, language: t.language_code, slug: u.slug })
    return map
  }, [catalog.trees])
  const languageUnits = [...unitInfo.entries()].filter(([, v]) => !language || v.language === language)

  const filters = {
    q: q || undefined,
    type: type || undefined,
    is_published: published === '' ? undefined : published === 'yes',
    is_challenge: challenge === '' ? undefined : challenge === 'yes',
  }
  const merged = !!language && !unit
  const single = useQuery({
    queryKey: ['admin', 'questions', 'page', unit, q, type, published, challenge, offset],
    queryFn: () => admin.questions({ ...filters, unit_id: unit || undefined, limit: PAGE, offset }),
    placeholderData: keepPreviousData,
    enabled: !merged,
  })
  const many = useQueries({
    queries: merged ? languageUnits.map(([id]) => ({
      queryKey: ['admin', 'questions', 'unit', id, q, type, published, challenge],
      queryFn: () => admin.questions({ ...filters, unit_id: id, limit: 100, offset: 0 }),
    })) : [],
  })
  const manyLoading = merged && many.some((r) => r.isPending)
  const items: AdminQuestion[] = merged
    ? many.flatMap((r) => r.data?.items ?? []).slice(offset, offset + PAGE)
    : single.data?.items ?? []
  const total = merged ? many.reduce((a, r) => a + (r.data?.total ?? 0), 0) : single.data?.total ?? 0

  const toggle = async (question: AdminQuestion) => {
    setError(null)
    try {
      await admin.setQuestionPublished(question.id, !question.is_published)
      void qc.invalidateQueries({ queryKey: ['admin'] })
      toast.show(question.is_published ? 'Question unpublished' : 'Question published')
    } catch (e) {
      // The server re-validates before publishing, for example a listening question needs audio.
      setError(e instanceof ApiError ? e.message : 'Could not change the question.')
    }
  }
  const reset = () => setOffset(0)
  const languages = (catalog.languages.data ?? []).filter((l) => l.is_learning_language)

  return (
    <div className="ap-stack">
      <header className="ap-page-head">
        <div><h1>Questions</h1><p>Admins see the correct answers here. Learners never receive them before they answer.</p></div>
      </header>
      <div className="ap-toolbar">
        <div className="field grow"><label htmlFor="qq">Search prompt</label><input id="qq" className="input" value={text} onChange={(e) => setText(e.target.value)} /></div>
        <div className="field"><label htmlFor="ql">Language</label>
          <select id="ql" className="select" value={language} onChange={(e) => { setLanguage(e.target.value); setUnit(''); reset() }}>
            <option value="">All languages</option>{languages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
          </select></div>
        <div className="field"><label htmlFor="qu">Unit</label>
          <select id="qu" className="select" value={unit} onChange={(e) => { setUnit(e.target.value); reset() }}>
            <option value="">All units</option>{languageUnits.map(([id, v]) => <option key={id} value={id}>{v.title}</option>)}
          </select></div>
        <div className="field"><label htmlFor="qt">Type</label>
          <select id="qt" className="select" value={type} onChange={(e) => { setType(e.target.value); reset() }}>
            <option value="">All</option>{TYPES.map((t) => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}
          </select></div>
        <div className="field"><label htmlFor="qp">Status</label>
          <select id="qp" className="select" value={published} onChange={(e) => { setPublished(e.target.value); reset() }}>
            <option value="">All</option><option value="yes">Published</option><option value="no">Draft</option>
          </select></div>
        <div className="field"><label htmlFor="qc">Kind</label>
          <select id="qc" className="select" value={challenge} onChange={(e) => { setChallenge(e.target.value); reset() }}>
            <option value="">All</option><option value="yes">Challenge</option><option value="no">Practice</option>
          </select></div>
      </div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {(merged ? manyLoading : single.isPending) && <LoadingBlock rows={4} />}
      {!merged && single.isError && <ErrorState error={single.error} onRetry={() => void single.refetch()} />}
      {!(merged ? manyLoading : single.isPending) && (
        <section className="ap-panel">
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Data table (scrollable)">
            <table className="table">
              <thead><tr><th>Prompt</th><th>Language</th><th>Type</th><th>Unit</th><th>Kind</th><th>Answers</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {items.map((qn) => {
                  const info = unitInfo.get(qn.unit_id)
                  const lang = info?.language
                  return (
                    <Fragment key={qn.id}>
                      <tr className={qn.is_published ? '' : 'is-draft-row'}>
                        <td>{qn.prompt}</td>
                        <td>{lang ? <LanguageTag code={lang} name={catalog.languages.data?.find((l) => l.code === lang)?.name ?? lang} /> : '-'}</td>
                        <td>{qn.type.replace('_', ' ')}</td><td>{info?.title ?? qn.unit_slug}</td>
                        <td>{qn.is_challenge ? 'Challenge' : 'Practice'}</td><td>{qn.answers_count}</td>
                        <td><span className={`chip ${qn.is_published ? 'chip-green' : 'chip-gold'}`}>{qn.is_published ? 'Published' : 'Draft'}</span></td>
                        <td className="row">
                          <button type="button" className="btn btn-sm btn-soft" aria-expanded={open === qn.id} onClick={() => setOpen(open === qn.id ? null : qn.id)}>{open === qn.id ? 'Hide' : 'Inspect'}</button>
                          <button type="button" className="btn btn-sm btn-soft" onClick={() => void toggle(qn)}>{qn.is_published ? 'Unpublish' : 'Publish'}</button>
                        </td>
                      </tr>
                      {open === qn.id && (
                        <tr><td colSpan={8}>
                          <ul className="option-list">
                            {qn.options.map((o) => (
                              <li key={o.id} className={o.is_correct || o.correct_position ? 'is-correct' : ''}>
                                {o.text}
                                {o.is_correct && <span className="chip chip-green">correct</span>}
                                {o.correct_position !== null && <span className="chip chip-green">position {o.correct_position}</span>}
                                {o.side && <span className="chip">{o.side} / {o.match_key}</span>}
                              </li>
                            ))}
                          </ul>
                          {qn.explanation && <p className="muted small">Explanation: {qn.explanation}</p>}
                        </td></tr>
                      )}
                    </Fragment>
                  )
                })}
                {items.length === 0 && <tr><td colSpan={8} className="muted">No questions match.</td></tr>}
              </tbody>
            </table>
          </div>
          <nav className="pager" aria-label="Pages">
            <button type="button" className="btn btn-soft btn-sm" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - PAGE))}>Previous</button>
            <span className="muted small">{total === 0 ? 0 : offset + 1}-{Math.min(offset + PAGE, total)} of {total}</span>
            <button type="button" className="btn btn-soft btn-sm" disabled={offset + PAGE >= total} onClick={() => setOffset((o) => o + PAGE)}>Next</button>
          </nav>
        </section>
      )}
    </div>
  )
}
