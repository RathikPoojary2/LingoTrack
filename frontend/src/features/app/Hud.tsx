import { useQuery } from '@tanstack/react-query'
import { Flame, Target, Zap } from 'lucide-react'
import { dashboard } from '../../api/endpoints'
import { useI18n } from '../../i18n/i18n'

/** Always-visible game HUD: real XP, streak and daily goal from GET /dashboard (cached; refreshed after every answer). */
export function Hud() {
  const { t } = useI18n()
  const q = useQuery({ queryKey: ['dashboard'], queryFn: dashboard.get, staleTime: 15_000 })
  if (!q.data) return <div className="hud hud-empty" aria-hidden />
  const s = q.data.stats
  const pct = s.daily_goal.target_xp ? Math.min(100, (s.daily_goal.earned_today_xp / s.daily_goal.target_xp) * 100) : 0
  return (
    <ul className="hud" aria-label={t('dash.stats')}>
      <li className="hud-chip hud-xp" title={t('dash.xp')}>
        <Zap size={18} aria-hidden /> <strong>{s.xp_total.toLocaleString()}</strong> <span className="sr-only">{t('dash.xp')}</span>
      </li>
      <li className="hud-chip hud-streak" title={t('dash.streak')}>
        <Flame size={18} aria-hidden /> <strong>{s.streak.current}</strong> <span className="sr-only">{t('dash.streak')}</span>
      </li>
      <li className="hud-chip hud-goal" title={t('dash.goal')}>
        <Target size={18} aria-hidden />
        <span className="hud-goal-bar" role="progressbar" aria-label={t('dash.goal')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
          <span style={{ width: `${pct}%` }} />
        </span>
        <span className="small">{s.daily_goal.earned_today_xp}/{s.daily_goal.target_xp}</span>
      </li>
    </ul>
  )
}
