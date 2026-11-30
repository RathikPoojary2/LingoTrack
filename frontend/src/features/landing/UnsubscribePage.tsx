import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { emailPrefs } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import { Mascot } from '../../ui/Mascot'

/**
 * Public page opened from the footer of a learning email. A link alone never changes anything: the person presses the button,
 * so mail scanners and link prefetchers cannot unsubscribe anyone by accident.
 */
export default function UnsubscribePage() {
  const [params] = useSearchParams()
  const token = params.get('t') ?? ''
  const [done, setDone] = useState(false)
  const run = useMutation({ mutationFn: () => emailPrefs.unsubscribe(token), onSuccess: () => setDone(true) })
  const error = run.error instanceof ApiError ? (run.error.status === 400 ? 'This unsubscribe link is not valid or is incomplete.' : run.error.message) : run.error ? 'Something went wrong. Please try again.' : null

  return (
    <main className="login">
      <div className="panel login-card">
        <div className="login-body">
          <Mascot mood={done ? 'sleep' : 'thinking'} size={130} float />
          <h1>{done ? 'You are unsubscribed' : 'Unsubscribe from learning emails'}</h1>
          {done ? (
            <p className="lead">You will no longer receive achievement, streak or reminder emails. You can turn them back on any time in Settings.</p>
          ) : (
            <p className="lead">Stop all achievement, streak and reminder emails from LingoTrack. Account messages are not affected.</p>
          )}
          {!done && !token && <div className="notice notice-error" role="alert">This page needs the link from your email.</div>}
          {error && <div className="notice notice-error" role="alert">{error}</div>}
          {!done && (
            <button type="button" className="btn btn-go" disabled={!token || run.isPending} onClick={() => run.mutate()}>
              {run.isPending ? 'Unsubscribing…' : 'Unsubscribe'}
            </button>
          )}
          <Link to="/app/settings" className="btn btn-ghost btn-sm">Manage email preferences</Link>
        </div>
      </div>
    </main>
  )
}
