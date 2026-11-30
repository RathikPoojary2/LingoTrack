import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { admin } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import { LoadingBlock, useToast } from '../../ui/primitives'

/* Plain admin content forms. Everything created here starts as a DRAFT (the API default): learners see nothing until an admin publishes,
   and the server validates every field again. English is required for meanings because it is the fallback language. */

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function useSubmit(onDone: () => void) {
  const toast = useToast()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (fn: () => Promise<unknown>, ok: string) => {
    setError(null)
    setBusy(true)
    try {
      await fn()
      toast.show(ok)
      onDone()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save.')
    } finally {
      setBusy(false)
    }
  }
  return { error, busy, submit }
}

const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/** Add a section (region) to a course. */
export function AddSectionForm({ courseId, onCreated }: { courseId: string; onCreated: () => void }) {
  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState('')
  const [goal, setGoal] = useState('')
  const { error, busy, submit } = useSubmit(() => { setTitle(''); setSlug(''); setGoal(''); onCreated() })
  const finalSlug = slug || slugify(title)
  const valid = title.trim().length > 0 && SLUG.test(finalSlug)
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!valid) return
    void submit(() => admin.createSection(courseId, { title: title.trim(), slug: finalSlug, goal: goal.trim() || null }), 'Section created as a draft')
  }
  return (
    <form className="card admin-form" onSubmit={onSubmit} aria-label="Add a section">
      <h3>Add a section</h3>
      <div className="grid-2">
        <div className="field"><label htmlFor="sec-title">Title</label><input id="sec-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} /></div>
        <div className="field"><label htmlFor="sec-slug">Slug (lowercase, hyphens)</label><input id="sec-slug" className="input" value={slug} placeholder={slugify(title)} onChange={(e) => setSlug(e.target.value)} aria-invalid={!!finalSlug && !SLUG.test(finalSlug)} /></div>
      </div>
      <div className="field"><label htmlFor="sec-goal">Goal (optional)</label><input id="sec-goal" className="input" value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={2000} /></div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      <div className="row"><button type="submit" className="btn btn-go btn-sm" disabled={!valid || busy}>Create section (draft)</button></div>
    </form>
  )
}

/** Add a unit to a section. */
export function AddUnitForm({ sectionId, onCreated }: { sectionId: string; onCreated: () => void }) {
  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState('')
  const [goal, setGoal] = useState('')
  const [pass, setPass] = useState('70')
  const { error, busy, submit } = useSubmit(() => { setTitle(''); setSlug(''); setGoal(''); onCreated() })
  const finalSlug = slug || slugify(title)
  const n = Number(pass)
  const valid = title.trim().length > 0 && SLUG.test(finalSlug) && Number.isInteger(n) && n >= 1 && n <= 100
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!valid) return
    void submit(() => admin.createUnit(sectionId, { title: title.trim(), slug: finalSlug, goal: goal.trim() || null, pass_threshold_percent: n }), 'Unit created as a draft')
  }
  return (
    <form className="admin-form admin-form-inline" onSubmit={onSubmit} aria-label="Add a unit">
      <h4>Add a unit</h4>
      <div className="grid-3">
        <div className="field"><label htmlFor={`u-title-${sectionId}`}>Title</label><input id={`u-title-${sectionId}`} className="input" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} /></div>
        <div className="field"><label htmlFor={`u-slug-${sectionId}`}>Slug</label><input id={`u-slug-${sectionId}`} className="input" value={slug} placeholder={slugify(title)} onChange={(e) => setSlug(e.target.value)} /></div>
        <div className="field"><label htmlFor={`u-pass-${sectionId}`}>Pass %</label><input id={`u-pass-${sectionId}`} className="input" inputMode="numeric" value={pass} onChange={(e) => setPass(e.target.value)} aria-invalid={!(Number.isInteger(n) && n >= 1 && n <= 100)} /></div>
      </div>
      <div className="field"><label htmlFor={`u-goal-${sectionId}`}>Goal (optional)</label><input id={`u-goal-${sectionId}`} className="input" value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={2000} /></div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      <button type="submit" className="btn btn-soft btn-sm" disabled={!valid || busy}>Create unit (draft)</button>
    </form>
  )
}

/** A unit's vocabulary with an add-word form (English meaning required, Hindi optional). */
export function UnitWords({ unitId, title }: { unitId: string; title: string }) {
  const qc = useQueryClient()
  const words = useQuery({ queryKey: ['admin', 'vocabulary', unitId], queryFn: () => admin.vocabulary(unitId) })
  const [word, setWord] = useState('')
  const [pron, setPron] = useState('')
  const [en, setEn] = useState('')
  const [hi, setHi] = useState('')
  const { error, busy, submit } = useSubmit(() => {
    setWord(''); setPron(''); setEn(''); setHi('')
    void qc.invalidateQueries({ queryKey: ['admin', 'vocabulary', unitId] })
    void qc.invalidateQueries({ queryKey: ['admin', 'courses'] })
  })
  const valid = word.trim().length > 0 && en.trim().length > 0
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!valid) return
    const meanings: Record<string, string> = { en: en.trim() }
    if (hi.trim()) meanings.hi = hi.trim()
    void submit(() => admin.createWord(unitId, { word: word.trim(), pronunciation: pron.trim() || null, meanings }), 'Word added')
  }
  return (
    <div className="admin-words" role="group" aria-label={`Words in ${title}`}>
      {words.isPending && <LoadingBlock rows={1} />}
      {words.data && (
        <ul className="admin-word-list">
          {words.data.map((w) => <li key={w.id}><strong>{w.word}</strong> <span className="muted">{Object.entries(w.meanings).map(([l, m]) => `${l}: ${m}`).join(' / ')}</span></li>)}
          {words.data.length === 0 && <li className="muted">No words yet.</li>}
        </ul>
      )}
      <form className="admin-form admin-form-inline" onSubmit={onSubmit} aria-label={`Add a word to ${title}`}>
        <div className="grid-3">
          <div className="field"><label htmlFor={`w-${unitId}`}>Word</label><input id={`w-${unitId}`} className="input" value={word} onChange={(e) => setWord(e.target.value)} required maxLength={200} /></div>
          <div className="field"><label htmlFor={`wp-${unitId}`}>Pronunciation (optional)</label><input id={`wp-${unitId}`} className="input" value={pron} onChange={(e) => setPron(e.target.value)} maxLength={200} /></div>
          <div className="field"><label htmlFor={`we-${unitId}`}>English meaning</label><input id={`we-${unitId}`} className="input" value={en} onChange={(e) => setEn(e.target.value)} required maxLength={200} /></div>
        </div>
        <div className="field"><label htmlFor={`wh-${unitId}`}>Hindi meaning (optional)</label><input id={`wh-${unitId}`} className="input" lang="hi" value={hi} onChange={(e) => setHi(e.target.value)} maxLength={200} /></div>
        {error && <div className="notice notice-error" role="alert">{error}</div>}
        <button type="submit" className="btn btn-soft btn-sm" disabled={!valid || busy}>Add word</button>
      </form>
    </div>
  )
}
