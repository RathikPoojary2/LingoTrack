import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { admin } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import type { AdminUserDetail } from '../../api/types'
import { ErrorState, LoadingBlock, useToast } from '../../ui/primitives'
import { LanguageTag } from './flags'

const PAGE = 25

export default function AdminUsers() {
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    const id = setTimeout(() => { setQ(text.trim()); setOffset(0) }, 300)
    return () => clearTimeout(id)
  }, [text])

  const list = useQuery({
    queryKey: ['admin', 'users', q, status, offset],
    queryFn: () => admin.users({ q: q || undefined, status: status || undefined, limit: PAGE, offset }),
    placeholderData: keepPreviousData,
  })

  return (
    <div className="ap-stack">
      <header className="ap-page-head"><div><h1>Users</h1><p>Search the directory, open an account and enable or disable it.</p></div></header>
      <div className="ap-toolbar">
        <div className="field grow"><label htmlFor="uq">Search name or email</label><input id="uq" className="input" value={text} onChange={(e) => setText(e.target.value)} /></div>
        <div className="field"><label htmlFor="us">Status</label>
          <select id="us" className="select" value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0) }}>
            <option value="">All</option><option value="active">Active</option><option value="disabled">Disabled</option>
          </select></div>
      </div>

      {list.isPending && <LoadingBlock rows={4} />}
      {list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {list.data && (
        <>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Data table (scrollable)">
            <table className="table">
              <thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Learning</th><th>XP</th><th>Streak</th><th>Last active</th><th><span className="sr-only">Open</span></th></tr></thead>
              <tbody>
                {list.data.items.map((u) => (
                  <tr key={u.id}>
                    <td>{u.name}</td><td>{u.email}</td>
                    <td><span className={`chip ${u.status === 'active' ? 'chip-green' : 'chip-coral'}`}>{u.status}</span></td>
                    <td>{u.learning_language ? <><LanguageTag code={u.learning_language.code} name={u.learning_language.name} /> <span className="muted small">{u.level ?? ''}</span></> : '-'}</td>
                    <td>{u.xp_total}</td><td>{u.current_streak}</td>
                    <td>{new Date(u.last_active_at).toLocaleDateString()}</td>
                    <td><button type="button" className="btn btn-sm btn-soft" onClick={() => setSelected(u.id)} aria-label={`Open ${u.name}`}>Open</button></td>
                  </tr>
                ))}
                {list.data.items.length === 0 && <tr><td colSpan={8} className="muted">No users match.</td></tr>}
              </tbody>
            </table>
          </div>
          <nav className="pager" aria-label="Pages">
            <button type="button" className="btn btn-soft btn-sm" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - PAGE))}>Previous</button>
            <span className="muted small">{list.data.total === 0 ? 0 : offset + 1}-{Math.min(offset + PAGE, list.data.total)} of {list.data.total}</span>
            <button type="button" className="btn btn-soft btn-sm" disabled={offset + PAGE >= list.data.total} onClick={() => setOffset((o) => o + PAGE)}>Next</button>
          </nav>
        </>
      )}
      {selected && <UserDetail id={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}

function UserDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const q = useQuery({ queryKey: ['admin', 'user', id], queryFn: () => admin.user(id) })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const setStatus = async (u: AdminUserDetail, next: 'active' | 'disabled') => {
    if (next === 'disabled' && !window.confirm(`Disable ${u.name}? They will be signed out of every request until re-enabled.`)) return
    setBusy(true)
    setError(null)
    try {
      const updated = await admin.setUserStatus(u.id, next)
      qc.setQueryData(['admin', 'user', id], updated)
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      toast.show(next === 'disabled' ? 'User disabled' : 'User enabled')
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not change the status.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <aside className="card detail-panel" aria-label="User details">
      <div className="row between">
        <h2>User details</h2>
        <button type="button" className="btn btn-sm btn-soft" onClick={onClose}>Close</button>
      </div>
      {q.isPending && <LoadingBlock rows={2} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.data && (
        <>
          <dl className="facts">
            <dt>Name</dt><dd>{q.data.name}</dd>
            <dt>Email</dt><dd>{q.data.email}</dd>
            <dt>Status</dt><dd>{q.data.status}</dd>
            <dt>Languages</dt><dd>{q.data.interface_language?.name ?? '-'} to {q.data.learning_language?.name ?? '-'} ({q.data.level ?? '-'})</dd>
            <dt>XP / streak</dt><dd>{q.data.xp_total} XP, streak {q.data.current_streak} (best {q.data.longest_streak})</dd>
            <dt>Course progress</dt><dd>{q.data.course_progress ? `${q.data.course_progress.units_completed}/${q.data.course_progress.units_total} units (${q.data.course_progress.percent}%)` : '-'}</dd>
            <dt>Words</dt><dd>{q.data.words_mastered} mastered of {q.data.words_encountered} met</dd>
            <dt>Answers</dt><dd>{q.data.answers_total}</dd>
            <dt>Achievements</dt><dd>{q.data.achievements_earned}</dd>
            <dt>Joined</dt><dd>{new Date(q.data.created_at).toLocaleString()}</dd>
          </dl>
          {error && <div className="notice notice-error" role="alert">{error}</div>}
          {q.data.status === 'active' ? (
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => void setStatus(q.data, 'disabled')}>Disable user</button>
          ) : (
            <button type="button" className="btn btn-go btn-sm" disabled={busy} onClick={() => void setStatus(q.data, 'active')}>Enable user</button>
          )}
          {/* <p className="muted small">The server blocks disabling an admin or your own account. Role changes are done with the operator command line, not here.</p> */}
        </>
      )}
    </aside>
  )
}
