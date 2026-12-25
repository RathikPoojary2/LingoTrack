import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { LogOut, Save } from 'lucide-react'
import { settings } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import type { SettingsOut } from '../../api/types'
import { useAuth } from '../../auth/auth'
import { isNativePlatform } from '../../config'
import { useI18n } from '../../i18n/i18n'
import EmailPreferences from './EmailPreferences'
import { SoundToggle } from '../../ui/SoundToggle'
import { QueryView, useToast } from '../../ui/primitives'

export default function Settings() {
  const { t } = useI18n()
  const q = useQuery({ queryKey: ['settings'], queryFn: settings.get })
  return (
    <div className="stack">
      <header>
        <h1>{t('settings.title')}</h1>
        <p className="lead">{t('settings.lead')}</p>
      </header>
      <QueryView query={q} rows={4}>{(s) => <SettingsView s={s} />}</QueryView>
    </div>
  )
}

function SettingsView({ s }: { s: SettingsOut }) {
  const { t } = useI18n()
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()

  const [goal, setGoal] = useState(String(s.daily_goal_xp))
  const [notify, setNotify] = useState(s.notifications_enabled)
  const [prefError, setPrefError] = useState<string | null>(null)
  const [savingPrefs, setSavingPrefs] = useState(false)

  useEffect(() => {
    setGoal(String(s.daily_goal_xp))
    setNotify(s.notifications_enabled)
  }, [s])

  const goalNum = Number(goal)
  const goalValid = Number.isInteger(goalNum) && goalNum >= 10 && goalNum <= 500

  const savePrefs = async () => {
    setSavingPrefs(true)
    setPrefError(null)
    try {
      const next = await settings.update({ daily_goal_xp: goalNum, notifications_enabled: notify })
      qc.setQueryData(['settings'], next)
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
      toast.show(t('settings.saved'))
    } catch (e) {
      setPrefError(e instanceof ApiError ? (e.fields.daily_goal_xp ?? e.message) : t('settings.couldNotSave'))
    } finally {
      setSavingPrefs(false)
    }
  }

  return (
    <>
      <section className="panel profile-card" aria-label={t('settings.account')}>
        {s.account.picture_url ? (
          <img className="avatar" src={s.account.picture_url} alt="" referrerPolicy="no-referrer" width={64} height={64} />
        ) : (
          <span className="avatar avatar-fallback" aria-hidden>{s.account.name.slice(0, 1).toUpperCase()}</span>
        )}
        <div>
          <h2>{s.account.name}</h2>
          <p className="muted">{s.account.email}</p>
          <span className="chip">{t('settings.level', { level: s.level })}</span>
        </div>
      </section>

      <section className="card stack" aria-labelledby="goal-h">
        <h2 id="goal-h">{t('settings.goal')}</h2>
        <div className="field">
          <label htmlFor="goal">{t('settings.goal.label')}</label>
          <input id="goal" className="input" inputMode="numeric" value={goal} onChange={(e) => setGoal(e.target.value)} aria-invalid={!goalValid} aria-describedby="goal-err" />
          {!goalValid && <span id="goal-err" className="field-error">{t('settings.goal.invalid')}</span>}
        </div>
        <label className="check">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> {t('settings.reminders')}
        </label>
        <p className="muted small">{t('settings.reminders.note')}</p>
        {prefError && <div className="notice notice-error" role="alert">{prefError}</div>}
        <div className="row">
          <button type="button" className="btn btn-go" disabled={!goalValid || savingPrefs} onClick={() => void savePrefs()}>
            <Save size={18} aria-hidden /> {savingPrefs ? t('common.saving') : t('settings.savePrefs')}
          </button>
        </div>
      </section>

      <EmailPreferences />

      <section className="panel row between" aria-label={t('settings.sound.session')}>
        <div className="row"><SoundToggle /><span>{t('settings.sound')}</span></div>
        <button type="button" className="btn btn-soft" onClick={() => void signOut().then(() => navigate(isNativePlatform() ? '/login' : '/', { replace: true }))}>
          <LogOut size={18} aria-hidden /> {t('nav.logout')}
        </button>
      </section>
    </>
  )
}
