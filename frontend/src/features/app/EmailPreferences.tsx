import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { emailPrefs } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import { ErrorState, LoadingBlock, useToast } from '../../ui/primitives'

/**
 * Learning-email choices (Settings page). Only nonessential emails can be switched off: the one-time welcome email is an
 * account message and is not governed by these. The existing "reminders" switch above stays the master switch.
 */
export default function EmailPreferences() {
  const qc = useQueryClient()
  const toast = useToast()
  const q = useQuery({ queryKey: ['email-prefs'], queryFn: emailPrefs.get })
  const save = useMutation({
    mutationFn: (body: { achievements?: boolean; reminders?: boolean }) => emailPrefs.update(body),
    onSuccess: (next) => { qc.setQueryData(['email-prefs'], next); toast.show('Email preferences saved') },
  })
  const error = save.error instanceof ApiError ? save.error.message : save.error ? 'Could not save your email preferences.' : null

  return (
    <section className="card stack" aria-labelledby="email-h">
      <h2 id="email-h">Learning emails</h2>
      {q.isPending && <LoadingBlock rows={2} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.data && (
        <>
          <p className="muted">You receive emails about your progress: achievements, streaks and practice reminders. You can switch either kind off here, or use the unsubscribe link in any email. Account messages, such as the one-time welcome email, are separate.</p>
          {q.data.unsubscribed && (
            <div className="notice notice-warn" role="status">
              You have unsubscribed from all learning emails.{' '}
              <button type="button" className="btn btn-sm btn-soft" disabled={save.isPending} onClick={() => save.mutate({ achievements: true, reminders: true })}>
                Turn learning emails back on
              </button>
            </div>
          )}
          {!q.data.notifications_enabled && (
            <div className="notice notice-warn" role="status">The reminders switch above is off, so no learning emails are sent whatever you choose here.</div>
          )}
          <label className="check">
            <input type="checkbox" checked={q.data.achievements && !q.data.unsubscribed} disabled={save.isPending}
              onChange={(e) => save.mutate({ achievements: e.target.checked })} />
            Achievements, streaks and course completion
          </label>
          <label className="check">
            <input type="checkbox" checked={q.data.reminders && !q.data.unsubscribed} disabled={save.isPending}
              onChange={(e) => save.mutate({ reminders: e.target.checked })} />
            Practice reminders when I have been away for a few days
          </label>
          {error && <div className="notice notice-error" role="alert">{error}</div>}
        </>
      )}
    </section>
  )
}
