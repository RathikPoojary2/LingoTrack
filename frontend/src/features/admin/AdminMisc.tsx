import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { admin } from '../../api/endpoints'
import { useAuth } from '../../auth/auth'
import { QueryView } from '../../ui/primitives'
import { AreaChart } from './AdminCharts'

/** Platform Activity: shows the daily activity the backend can supply and states plainly what it cannot. */
export function AdminActivity() {
  const analytics = useQuery({ queryKey: ['admin', 'analytics', 30], queryFn: () => admin.analytics(30) })
  return (
    <div className="ap-stack">
      <header className="ap-page-head"><div><h1>Platform Activity</h1><p>Daily activity of the last 30 days from stored data.</p></div></header>
      <div className="notice notice-info" role="note">
        <div>
          <strong>Event feed not available.</strong> The backend does not record an activity log (for example "unit published" or "user registered" events),
          so a live feed would have to be invented. What follows is real: daily active and new users, and practice answers. A feed needs an audit-log
          table and endpoint in the backend first.
        </div>
      </div>
      <QueryView query={analytics} rows={3}>
        {(a) => (
          <div className="ap-grid-2">
            <section className="ap-panel"><h2>Active users per day</h2><AreaChart data={a.active_users} label="Active users per day" color="#2f9e6b" /></section>
            <section className="ap-panel"><h2>New users per day</h2><AreaChart data={a.new_users} label="New users per day" /></section>
            <section className="ap-panel"><h2>Practice answers per day</h2><AreaChart data={a.practice.answers_per_day} label="Practice answers per day" color="#2a8fa8" /></section>
          </div>
        )}
      </QueryView>
    </div>
  )
}

/** Settings: the backend has no platform-level settings endpoint, so this page only shows the account and where real controls live. */
export function AdminSettings() {
  const { user } = useAuth()
  return (
    <div className="ap-stack">
      <header className="ap-page-head"><div><h1>Settings</h1><p>Your admin account and where platform controls live.</p></div></header>
      <section className="ap-panel">
        <h2>Account</h2>
        <dl className="facts">
          <dt>Name</dt><dd>{user?.name}</dd>
          <dt>Email</dt><dd>{user?.email}</dd>
          <dt>Role</dt><dd>{user?.role}</dd>
        </dl>
        <p className="muted small">The admin role is assigned server-side and cannot be granted from this portal.</p>
      </section>
      <section className="ap-panel">
        <h2>Platform controls that exist today</h2>
        <ul className="ap-links">
          <li><Link to="/admin/languages">Languages</Link>: switch languages on or off and choose which can be learned.</li>
          <li><Link to="/admin/content/units">Units</Link>: publish units and set the pass threshold.</li>
          <li><Link to="/admin/users">Users</Link>: enable or disable learner accounts.</li>
        </ul>
        <div className="notice notice-info" role="note"><div><strong>Not available yet:</strong> global platform settings, announcements and role management have no backend endpoints.</div></div>
      </section>
    </div>
  )
}
