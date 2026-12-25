import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeft, ArrowRight, Rocket } from 'lucide-react'
import { languages, onboarding } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import { useAuth } from '../../auth/auth'
import { useI18n } from '../../i18n/i18n'
import { registerBackInterceptor } from '../../platform/nativeLifecycle'
import { Mascot } from '../../ui/Mascot'
import { Confetti, ErrorState, LoadingBlock } from '../../ui/primitives'
import { RegionScene } from '../../ui/scenes'
import { LanguagePicker } from './LanguagePicker'

export default function Onboarding() {
  const { t } = useI18n()
  const { user, refresh } = useAuth()
  const navigate = useNavigate()
  const langs = useQuery({ queryKey: ['languages'], queryFn: languages.list, staleTime: 5 * 60_000 })
  const status = useQuery({ queryKey: ['onboarding'], queryFn: onboarding.status })
  const [step, setStep] = useState(0)
  const [iface, setIface] = useState<string | null>(null)
  const [learning, setLearning] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (done || step <= 0) return
    return registerBackInterceptor(() => {
      if (busy) return true
      setStep((s) => Math.max(0, s - 1))
      return true
    })
  }, [done, step, busy])

  if (langs.isPending || status.isPending) return <div className="container onboard"><LoadingBlock rows={3} /></div>
  if (langs.isError) return <div className="container onboard"><ErrorState error={langs.error} onRetry={() => void langs.refetch()} /></div>
  if (status.isError) return <div className="container onboard"><ErrorState error={status.error} onRetry={() => void status.refetch()} /></div>
  if (status.data.onboarding_completed && !done) return <Navigate to="/app" replace />

  const level = status.data.recommended_level ?? 'A1'
  const learningName = langs.data.find((l) => l.code === learning)?.name
  const steps = [t('onboarding.s1'), t('onboarding.s2'), t('onboarding.s3')]

  const finish = async () => {
    if (!iface || !learning) return
    setBusy(true)
    setError(null)
    try {
      await onboarding.complete({ interface_language: iface, learning_language: learning, level })
      await refresh()
      setDone(true)
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, t('error.generic')))
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <div className="container onboard">
        <motion.div className="panel onboard-card celebrate" initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
          <Confetti />
          <Mascot mood="celebrate" size={170} float />
          <h1>{t('onboarding.done', { name: user ? `, ${user.name.split(' ')[0]}` : '' })}</h1>
          <p className="lead">{t('onboarding.done.lead', { language: learningName ?? '' })}</p>
          <button type="button" className="btn btn-go btn-lg" onClick={() => navigate('/app/learn', { replace: true })}>
            <Rocket size={22} aria-hidden /> {t('onboarding.start_learning')}
          </button>
        </motion.div>
      </div>
    )
  }

  return (
    <div className="container onboard">
      <div className="panel onboard-card">
        <RegionScene kind="portal" className="onboard-scene" />
        <div className="onboard-head">
          <Mascot mood={step === 2 ? 'celebrate' : 'idle'} size={104} float />
          <div>
            <p className="eyebrow">{t('onboarding.step', { n: step + 1, total: steps.length })}</p>
            <h1>{step === 0 ? t('onboarding.q1') : step === 1 ? t('onboarding.q2') : t('onboarding.q3')}</h1>
          </div>
        </div>
        <ol className="stepper" aria-label={t('onboarding.step', { n: step + 1, total: steps.length })}>
          {steps.map((s, i) => (
            <li key={s} className={i === step ? 'is-current' : i < step ? 'is-done' : ''} aria-current={i === step ? 'step' : undefined}>{s}</li>
          ))}
        </ol>

        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.2 }}>
            {step === 0 && <LanguagePicker languages={langs.data} interfaceCode={iface} learningCode={learning} onInterface={setIface} />}
            {step === 1 && (
              <>
                <LanguagePicker languages={langs.data} interfaceCode={iface} learningCode={learning} onLearning={setLearning} />
                <p className="muted small">{t('onboarding.note')}</p>
              </>
            )}
            {step === 2 && (
              <div className="level-card" role="group" aria-label={t('onboarding.s3')}>
                <span className="level-badge">{level}</span>
                <div>
                  <h2>{t('onboarding.beginner', { level })}</h2>
                  <p className="muted">{t('onboarding.beginner.text', { language: langs.data.find((l) => l.code === iface)?.name ?? '' })}</p>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        {error && <div className="notice notice-error" role="alert">{error.fields.learning_language ?? error.message}</div>}

        <div className="step-actions">
          <button type="button" className="btn btn-soft" disabled={step === 0 || busy} onClick={() => setStep((s) => s - 1)}>
            <ArrowLeft size={18} aria-hidden /> {t('common.back')}
          </button>
          {step < 2 ? (
            <button type="button" className="btn btn-go" disabled={step === 0 ? !iface : !learning} onClick={() => setStep((s) => s + 1)}>
              {t('action.continue')} <ArrowRight size={18} aria-hidden />
            </button>
          ) : (
            <button type="button" className="btn btn-go btn-lg" disabled={busy} onClick={() => void finish()}>
              <Rocket size={20} aria-hidden /> {busy ? t('onboarding.settingUp') : t('onboarding.start_learning')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
