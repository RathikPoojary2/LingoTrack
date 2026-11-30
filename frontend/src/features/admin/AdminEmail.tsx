import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { admin } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import type { AdminEmailDelivery } from '../../api/types'
import { EmptyState, ErrorState, LoadingBlock, useToast } from '../../ui/primitives'

const STATUSES = ['queued', 'sending', 'retrying', 'accepted', 'delivered', 'failed', 'bounced', 'complained', 'suppressed', 'skipped']
const STATUS_CLASS: Record<string, string> = {
  delivered: 'is-complete', accepted: 'is-partial', queued: 'is-partial', sending: 'is-partial', retrying: 'is-draft',
  failed: 'is-none', bounced: 'is-none', complained: 'is-none', suppressed: 'is-draft', skipped: 'is-not-learning',
}
const PAGE = 20
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '-')
const message = (e: unknown) => (e instanceof ApiError ? e.message : 'The request failed.')

export default function AdminEmail() {
  const q = useQuery({ queryKey: ['admin', 'email', 'overview'], queryFn: admin.emailOverview })
  const [preview, setPreview] = useState<string | null>(null)
  return (
    <div className="ap-stack">
      <header className="ap-page-head">
        <div>
          <h1>Email</h1>
          <p>Automatic emails to learners. Statuses show only what the provider has actually reported: &ldquo;accepted&rdquo; is not the same as delivered.</p>
        </div>
      </header>
      {q.isPending && <LoadingBlock rows={3} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.data && (
        <>
          {!q.data.provider.configured && (
            <div className="notice notice-warn" role="status">
              Email delivery is switched off ({q.data.provider.name}). Events are recorded as &ldquo;skipped&rdquo; and nothing is sent. Set EMAIL_PROVIDER and the provider key on the server to enable it.
            </div>
          )}
          <section className="ap-ribbon" aria-label="Delivery totals">
            <div className="ap-stat"><strong>{q.data.total}</strong><span className="ap-stat-label">Total recorded</span></div>
            {Object.entries(q.data.totals).map(([status, n]) => (
              <div key={status} className="ap-stat"><strong>{n}</strong><span className="ap-stat-label">{status}</span></div>
            ))}
            <div className="ap-stat"><strong>{q.data.suppressed_addresses}</strong><span className="ap-stat-label">Suppressed addresses</span></div>
          </section>

          <section aria-label="Templates">
            <h2>Templates</h2>
            <ul className="ah-list">
              {q.data.templates.map((t) => (
                <li key={t.name} className="ah-item">
                  <div className="ah-item-main">
                    <h3>{t.name}</h3>
                    <p className="muted small">{t.event_type} · {t.category}</p>
                  </div>
                  <span className={`ap-state ${t.active ? 'is-complete' : 'is-none'}`}>{t.active ? 'active' : 'switched off'}</span>
                  <div className="ah-actions">
                    <button type="button" className="btn btn-sm btn-soft" onClick={() => setPreview(t.name)}>Preview <span className="sr-only">{t.name}</span></button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
          {preview && <Preview name={preview} onClose={() => setPreview(null)} />}
          <Deliveries />
        </>
      )}
    </div>
  )
}

function Preview({ name, onClose }: { name: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ['admin', 'email', 'preview', name], queryFn: () => admin.emailPreview(name) })
  const [mode, setMode] = useState<'html' | 'text'>('html')
  return (
    <section className="ae-preview" aria-label={`Preview of ${name}`}>
      <div className="row between">
        <h2>Preview: {name} <span className="chip chip-gold">sample data</span></h2>
        <button type="button" className="btn btn-sm btn-soft" onClick={onClose}>Close preview</button>
      </div>
      {q.isPending && <LoadingBlock rows={2} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.data && (
        <>
          <p className="small"><strong>Subject:</strong> {q.data.subject}</p>
          <div className="ap-tabs" role="group" aria-label="Preview format">
            <button type="button" aria-pressed={mode === 'html'} className={`ap-tab ${mode === 'html' ? 'is-active' : ''}`} onClick={() => setMode('html')}>HTML</button>
            <button type="button" aria-pressed={mode === 'text'} className={`ap-tab ${mode === 'text' ? 'is-active' : ''}`} onClick={() => setMode('text')}>Plain text</button>
          </div>
          {mode === 'html' ? (
            // sandbox="" blocks scripts, forms and navigation: the preview is inert even if a template were ever wrong
            <iframe title={`${name} email preview`} className="ae-frame" sandbox="" srcDoc={q.data.html} />
          ) : (
            <pre className="ae-text">{q.data.text}</pre>
          )}
        </>
      )}
    </section>
  )
}

function Deliveries() {
  const qc = useQueryClient()
  const toast = useToast()
  const [status, setStatus] = useState('')
  const [offset, setOffset] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const q = useQuery({
    queryKey: ['admin', 'email', 'deliveries', status, offset],
    queryFn: () => admin.emailDeliveries({ status: status || undefined, limit: PAGE, offset }),
  })
  const retry = useMutation({
    mutationFn: (id: string) => admin.emailRetry(id),
    onSuccess: () => { setError(null); toast.show('Re-queued for sending'); void qc.invalidateQueries({ queryKey: ['admin', 'email'] }) },
    onError: (e) => setError(message(e)),
  })
  return (
    <section aria-label="Send attempts">
      <h2>Send attempts</h2>
      <label className="ah-filter">
        <span>Status</span>
        <select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0) }}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {q.isPending && <LoadingBlock rows={3} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.data && q.data.items.length === 0 && <EmptyState title="No sends recorded">Emails appear here when a learner registers, earns something or is reminded.</EmptyState>}
      {q.data && q.data.items.length > 0 && (
        <>
          <ul className="ah-list">
            {q.data.items.map((d) => <DeliveryRow key={d.id} d={d} busy={retry.isPending} onRetry={() => retry.mutate(d.id)} />)}
          </ul>
          <div className="row">
            <button type="button" className="btn btn-sm btn-soft" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Newer</button>
            <span className="muted small">{offset + 1}-{Math.min(offset + PAGE, q.data.total)} of {q.data.total}</span>
            <button type="button" className="btn btn-sm btn-soft" disabled={offset + PAGE >= q.data.total} onClick={() => setOffset(offset + PAGE)}>Older</button>
          </div>
        </>
      )}
    </section>
  )
}

function DeliveryRow({ d, busy, onRetry }: { d: AdminEmailDelivery; busy: boolean; onRetry: () => void }) {
  return (
    <li className="ah-item">
      <div className="ah-item-main">
        <h3>{d.event_type} <span className="muted small">· {d.template}</span></h3>
        <p className="muted small">
          To {d.recipient}{d.user_id ? ` (user ${d.user_id.slice(0, 8)})` : ''} · attempts {d.attempts} · created {when(d.created_at)}
          {d.accepted_at ? ` · accepted ${when(d.accepted_at)}` : ''}{d.delivered_at ? ` · delivered ${when(d.delivered_at)}` : ''}
          {d.next_attempt_at && (d.status === 'retrying' || d.status === 'queued') ? ` · next try ${when(d.next_attempt_at)}` : ''}
        </p>
        {d.last_error && <p className="ah-error">{d.last_error}</p>}
      </div>
      <span className={`ap-state ${STATUS_CLASS[d.status] ?? ''}`}>{d.status}</span>
      <div className="ah-actions">
        {d.status === 'failed' && !d.provider_message_id && (
          <button type="button" className="btn btn-sm btn-teal" disabled={busy} onClick={onRetry}>Retry <span className="sr-only">{d.event_type}</span></button>
        )}
      </div>
    </li>
  )
}
