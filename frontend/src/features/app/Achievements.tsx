import { Showcase3D } from '../../ui/three/Showcase3D'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { achievements } from '../../api/endpoints'
import { useI18n } from '../../i18n/i18n'
import { ProgressBar, QueryView, WorldHead } from '../../ui/primitives'
import { AchievementIcon } from './AchievementIcon'

export default function Achievements() {
  const { t, locale } = useI18n()
  const q = useQuery({ queryKey: ['achievements'], queryFn: achievements.list })
  return (
    <div className="stack">
      <QueryView query={q} rows={4}>
        {(d) => (
          <>
            <WorldHead kind="castle" aside={<Showcase3D kind="lumo" label={t('show.lumo')} />}>
              <h1>{t('ach.title')}</h1>
              <p className="lead">{t('ach.lead', { earned: d.earned_count, total: d.total_count })}</p>
              <ProgressBar value={d.total_count ? (d.earned_count / d.total_count) * 100 : 0} label={t('ach.progress')} tone="gold" />
            </WorldHead>
            <ul className="ach-grid">
              {d.achievements.map((a, i) => (
                <motion.li
                  key={a.code}
                  className={`card ach-card ${a.earned ? 'is-earned' : ''}`}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(i * 0.04, 0.4) }}
                >
                  <AchievementIcon name={a.icon} earned={a.earned} size={34} />
                  <div>
                    <h2>{a.name}</h2>
                    <p className="muted">{a.description}</p>
                    {a.earned ? (
                      <span className="chip chip-green">{a.earned_at ? t('ach.earnedOn', { date: new Date(a.earned_at).toLocaleDateString(locale) }) : t('ach.earned')}</span>
                    ) : (
                      <>
                        <ProgressBar value={a.percent} label={`${a.name}: ${a.current} / ${a.threshold}`} tone="gold" />
                        <span className="small muted">{a.current} / {a.threshold}</span>
                      </>
                    )}
                  </div>
                </motion.li>
              ))}
            </ul>
          </>
        )}
      </QueryView>
    </div>
  )
}
