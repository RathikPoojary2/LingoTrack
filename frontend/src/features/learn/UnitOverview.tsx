import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Play, RotateCcw } from 'lucide-react'
import { learn } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import { useOptionalAuthUser } from '../../auth/auth'
import { useI18n } from '../../i18n/i18n'
import { Mascot } from '../../ui/Mascot'
import { ErrorState, LoadingBlock } from '../../ui/primitives'
import { RegionScene, unitIcon, wordIcon } from '../../ui/scenes'
import { SpeakButton } from '../exercises/SpeakButton'
import { hasResumableLessonProgress, markLessonRestartPending, useSyncedLessonCheckpoint } from './lessonCheckpoint'
import { useLearningLanguage } from '../shared/useLearningLanguage'
import { useSectionScene } from '../shared/useSectionScene'

export default function UnitOverview() {
  const { t } = useI18n()
  const { unitId = '' } = useParams()
  const user = useOptionalAuthUser()
  const lang = useLearningLanguage()
  const unit = useQuery({ queryKey: ['unit', unitId], queryFn: () => learn.unit(unitId) })
  const progress = useQuery({ queryKey: ['progress'], queryFn: () => learn.progress() })
  const { kind } = useSectionScene(unit.data?.section_id)
  const checkpoint = useSyncedLessonCheckpoint({
    userId: user?.id,
    languageCode: lang,
    unitId: unit.data?.id,
    sectionId: unit.data?.section_id,
    enabled: Boolean(unit.data && user?.id),
  })

  if (unit.isPending) return <LoadingBlock rows={4} />
  if (unit.isError) {
    if (unit.error instanceof ApiError && unit.error.status === 403) {
      return (
        <div className="state panel" role="alert">
          <Mascot mood="sleep" size={120} />
          <h2>{t('unit.locked')}</h2>
          <p>{t('unit.locked.text')}</p>
          <Link className="btn btn-go" to="/app/learn">{t('unit.backPath')}</Link>
        </div>
      )
    }
    return <ErrorState error={unit.error} onRetry={() => void unit.refetch()} />
  }

  const u = unit.data
  const Icon = unitIcon(u.slug)
  const item = progress.data?.courses.flatMap((c) => c.units).find((x) => x.unit_id === u.id)
  const hasResume = hasResumableLessonProgress(checkpoint)
  const stageLabel = hasResume && checkpoint ? t(`lesson.stage.${checkpoint.step}` as const) : null
  const verb = stageLabel
    ? t('unit.resume', { stage: stageLabel })
    : u.status === 'completed' ? t('unit.replay') : u.status === 'in_progress' ? t('unit.continue') : t('unit.start')

  return (
    <div className="stack">
      <Link className="btn btn-ghost btn-sm back-link" to="/app/learn"><ArrowLeft size={18} aria-hidden /> {t('map.learningPath')}</Link>
      <section className="panel unit-hero">
        <RegionScene kind={kind} className="unit-hero-scene" />
        <div className="unit-hero-body">
          <div className="unit-hero-mascot">
            <Mascot mood={u.status === 'completed' ? 'celebrate' : 'idle'} size={130} float />
            <span className="intro-badge" aria-hidden><Icon size={36} /></span>
          </div>
          <div>
            <span className={`chip ${u.status === 'completed' ? 'chip-green' : u.status === 'in_progress' ? 'chip-gold' : ''}`}>{t(`map.status.${u.status}` as const)}</span>
            <h1>{u.title}</h1>
            {u.goal && <p className="lead">{u.goal}</p>}
            {u.intro && <p className="muted">{u.intro}</p>}
            <div className="row">
              <Link
                className="btn btn-go btn-lg"
                to={!hasResume && u.status === 'completed' ? `/app/learn/unit/${u.id}/lesson?restart=1` : `/app/learn/unit/${u.id}/lesson`}
              >
                {u.status === 'completed' && !hasResume ? <RotateCcw size={20} aria-hidden /> : <Play size={20} aria-hidden />} {verb}
              </Link>
              {hasResume && (
                <Link
                  className="btn btn-soft"
                  to={`/app/learn/unit/${u.id}/lesson?restart=1`}
                  onClick={() => markLessonRestartPending({ userId: user?.id, languageCode: lang, unitId: u.id, sectionId: u.section_id, serverVersion: checkpoint?.serverVersion })}
                >
                  <RotateCcw size={18} aria-hidden /> {t('unit.restart')}
                </Link>
              )}
              {item?.last_score && <span className="chip chip-gold">{t('unit.lastChallenge', { correct: item.last_score.correct, total: item.last_score.total, percent: item.last_score.percent })}</span>}
              {item && item.attempts_count > 0 && <span className="chip">{t('unit.attempts', { n: item.attempts_count })}</span>}
            </div>
            {u.challenge_question_count > 0 && <p className="muted small">{t('unit.passAt', { percent: u.pass_threshold_percent })}</p>}
          </div>
        </div>
      </section>

      {u.vocabulary.length > 0 && (
        <section aria-labelledby="words-h">
          <h2 id="words-h">{t('unit.words')}</h2>
          <ul className="word-deck">
            {u.vocabulary.map((w) => {
              const WIcon = wordIcon(w.meaning ?? '') ?? wordIcon(w.word)
              return (
                <li key={w.id} className="card word-chip">
                  {WIcon && <span className="word-art-sm" aria-hidden><WIcon size={26} /></span>}
                  <div>
                    <strong lang={lang}>{w.word}</strong>
                    {w.pronunciation && <span className="muted small"> /{w.pronunciation}/</span>}
                    <div className="muted">{w.meaning}</div>
                  </div>
                  <SpeakButton text={w.word} lang={lang} audioRef={w.audio_ref} />
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
