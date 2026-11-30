import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, PencilLine } from 'lucide-react'
import { admin } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import type { AdminUnit } from '../../api/types'
import { ErrorState, LoadingBlock, useToast } from '../../ui/primitives'
import { AddSectionForm, AddUnitForm, UnitWords } from './AdminForms'
import { LanguageTag } from './flags'

/** Courses and units: per-course learning world, publishing controls and the existing pass thresholds. */
export default function AdminContent() {
  const courses = useQuery({ queryKey: ['admin', 'courses'], queryFn: admin.courses })
  const languages = useQuery({ queryKey: ['admin', 'languages'], queryFn: admin.languages })
  const [courseId, setCourseId] = useState<string | null>(null)
  const id = courseId ?? courses.data?.[0]?.id ?? null
  const nameOf = (code: string) => languages.data?.find((l) => l.code === code)?.name ?? code.toUpperCase()

  return (
    <div className="ap-stack">
      <header className="ap-page-head">
        <div>
          <h1>Courses</h1>
          <p>Each course is a learning world. Publish courses and units, and set the pass threshold learners need to unlock the next unit.</p>
        </div>
      </header>
      {courses.isPending && <LoadingBlock rows={3} />}
      {courses.isError && <ErrorState error={courses.error} onRetry={() => void courses.refetch()} />}
      {courses.data && courses.data.length === 0 && <p className="muted">No courses yet.</p>}
      {courses.data && courses.data.length > 0 && (
        <>
          <div className="ap-tabs" role="tablist" aria-label="Courses">
            {courses.data.map((c) => (
              <button key={c.id} type="button" role="tab" aria-selected={c.id === id} className={`ap-tab ${c.id === id ? 'is-active' : ''}`} onClick={() => setCourseId(c.id)}>
                <LanguageTag code={c.language_code} name={nameOf(c.language_code)} />
                <span className="ap-tab-meta">{c.level}{c.is_published ? '' : ' - draft'}</span>
              </button>
            ))}
          </div>
          {id && <CourseTree key={id} courseId={id} nameOf={nameOf} />}
        </>
      )}
    </div>
  )
}

function CourseTree({ courseId, nameOf }: { courseId: string; nameOf: (code: string) => string }) {
  const qc = useQueryClient()
  const toast = useToast()
  const tree = useQuery({ queryKey: ['admin', 'course', courseId], queryFn: () => admin.courseTree(courseId) })
  const [error, setError] = useState<string | null>(null)

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin', 'course', courseId] })
    void qc.invalidateQueries({ queryKey: ['admin', 'courses'] })
    void qc.invalidateQueries({ queryKey: ['admin', 'overview'] })
  }
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setError(null)
    try {
      await fn()
      refresh()
      toast.show(ok)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save.')
    }
  }

  if (tree.isPending) return <LoadingBlock rows={3} />
  if (tree.isError) return <ErrorState error={tree.error} onRetry={() => void tree.refetch()} />
  const c = tree.data
  return (
    <div className="ap-stack">
      <section className="ap-panel ap-course-head">
        <div>
          <LanguageTag code={c.language_code} name={nameOf(c.language_code)} all height={22} />
          <h2>{c.title}</h2>
          <p className="muted">{c.sections_count} sections, {c.units_count} units - {c.is_published ? 'Published' : 'Draft'}</p>
        </div>
        <button type="button" className={`btn btn-sm ${c.is_published ? 'btn-soft' : 'btn-go'}`} onClick={() => void run(() => admin.updateCourse(c.id, { is_published: !c.is_published }), c.is_published ? 'Course unpublished' : 'Course published')}>
          {c.is_published ? 'Unpublish course' : 'Publish course'}
        </button>
      </section>
      {error && <div className="notice notice-error" role="alert">{error}</div>}

      {c.sections.map((s, si) => (
        <section key={s.id} className="ap-panel">
          <h3>{s.title} {!s.is_published && <span className="chip">draft</span>}</h3>
          <ol className="ap-world" aria-label={`Learning world of ${s.title}`}>
            {s.units.map((u, i) => (
              <li key={u.id} className={u.is_published ? 'is-published' : 'is-draft'} style={{ marginTop: (i + si) % 2 ? 14 : 0 }}>
                <span className="ap-portal" aria-hidden>{u.is_published ? <Check size={18} /> : <PencilLine size={16} />}</span>
                <span className="ap-portal-label">{u.title}</span>
                <span className="ap-portal-meta">{u.is_published ? 'Published' : 'Draft'} - pass {u.pass_threshold_percent}%</span>
              </li>
            ))}
            {s.units.length === 0 && <li className="muted">No units yet.</li>}
          </ol>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Data table (scrollable)">
            <table className="table">
              <thead><tr><th>Unit</th><th>Words</th><th>Sentences</th><th>Questions</th><th>Pass %</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{s.units.map((u) => <UnitRow key={u.id} unit={u} onSave={(body, ok) => run(() => admin.updateUnit(u.id, body), ok)} />)}</tbody>
            </table>
          </div>
          <AddUnitForm sectionId={s.id} onCreated={refresh} />
        </section>
      ))}
      <AddSectionForm courseId={c.id} onCreated={refresh} />
    </div>
  )
}

export function UnitRow({ unit, onSave }: { unit: AdminUnit; onSave: (body: Record<string, unknown>, ok: string) => Promise<void> }) {
  const [pass, setPass] = useState(String(unit.pass_threshold_percent))
  const [wordsOpen, setWordsOpen] = useState(false)
  const n = Number(pass)
  const valid = Number.isInteger(n) && n >= 1 && n <= 100
  return (
    <>
      <tr>
        <td>{unit.title}</td>
        <td>{unit.vocabulary_count}</td>
        <td>{unit.sentences_count}</td>
        <td>{unit.questions_published}/{unit.questions_total} published</td>
        <td>
          <label className="sr-only" htmlFor={`pass-${unit.id}`}>Pass threshold for {unit.title}</label>
          <input id={`pass-${unit.id}`} className="input input-narrow" inputMode="numeric" value={pass} onChange={(e) => setPass(e.target.value)} aria-invalid={!valid} />
        </td>
        <td><span className={`chip ${unit.is_published ? 'chip-green' : ''}`}>{unit.is_published ? 'Published' : 'Draft'}</span></td>
        <td className="row">
          <button type="button" className="btn btn-sm btn-soft" disabled={!valid || n === unit.pass_threshold_percent} onClick={() => void onSave({ pass_threshold_percent: n }, 'Pass threshold saved')}>Save %</button>
          <button type="button" className="btn btn-sm btn-soft" onClick={() => void onSave({ is_published: !unit.is_published }, unit.is_published ? 'Unit unpublished' : 'Unit published')}>{unit.is_published ? 'Unpublish' : 'Publish'}</button>
          <button type="button" className="btn btn-sm btn-soft" aria-expanded={wordsOpen} onClick={() => setWordsOpen((o) => !o)}>Words</button>
        </td>
      </tr>
      {wordsOpen && <tr><td colSpan={7}><UnitWords unitId={unit.id} title={unit.title} /></td></tr>}
    </>
  )
}
