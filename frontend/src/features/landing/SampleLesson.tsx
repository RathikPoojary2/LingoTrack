import { useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import { Check, RotateCcw } from 'lucide-react'
import { useI18n } from '../../i18n/i18n'
import { useSound } from '../../sound/sound'
import { Mascot, type MascotMood } from '../../ui/Mascot'
import { Confetti, ProgressBar, XpPop } from '../../ui/primitives'
import { TileBuilder, type Tile } from '../exercises/TileBuilder'

/** Fixed, local sample content. Nothing here is sent to the backend and no real XP or progress is created. */
export const SAMPLE = {
  prompt: 'I would like a coffee, please.',
  tiles: [
    { id: 't-ich', text: 'Ich' },
    { id: 't-tee', text: 'Tee' },
    { id: 't-bitte', text: 'bitte' },
    { id: 't-moechte', text: 'möchte' },
    { id: 't-habe', text: 'habe' },
    { id: 't-einen', text: 'einen' },
    { id: 't-kaffee', text: 'Kaffee' },
  ] as Tile[],
  answer: ['t-ich', 't-moechte', 't-einen', 't-kaffee', 't-bitte'],
  xp: 10,
}

export function isSampleCorrect(ids: string[]): boolean {
  return ids.length === SAMPLE.answer.length && ids.every((id, i) => id === SAMPLE.answer[i])
}

type Phase = 'building' | 'correct' | 'wrong'

export function SampleLesson({ onMood }: { onMood?: (m: MascotMood) => void }) {
  const { t } = useI18n()
  const { play } = useSound()
  const [value, setValue] = useState<string[]>([])
  const [phase, setPhase] = useState<Phase>('building')
  const [sampleXp, setSampleXp] = useState(0)
  const [pop, setPop] = useState(0)
  const [shake, setShake] = useState(0)

  const mood: MascotMood = phase === 'correct' ? 'celebrate' : phase === 'wrong' ? 'incorrect' : value.length ? 'thinking' : 'idle'
  const setMood = (next: Phase) => {
    setPhase(next)
    onMood?.(next === 'correct' ? 'celebrate' : next === 'wrong' ? 'incorrect' : 'idle')
  }

  const check = () => {
    if (isSampleCorrect(value)) {
      setMood('correct')
      setSampleXp((x) => x + SAMPLE.xp)
      setPop((n) => n + 1)
      play('correct')
      setTimeout(() => play('xp'), 200)
    } else {
      setMood('wrong')
      setShake((n) => n + 1)
      play('wrong')
    }
  }
  const reset = () => {
    setValue([])
    setMood('building')
  }

  return (
    <div className="panel sample" id="sample-lesson">
      <div className="sample-head">
        <Mascot mood={mood} size={104} float />
        <div>
          <p className="eyebrow">{t('sample.label')}</p>
          <h3 id="sample-prompt">{t('sample.prompt', { sentence: SAMPLE.prompt })}</h3>
          <p className="muted small">{t('sample.help')}</p>
        </div>
      </div>

      <motion.div className="paper-stage card" key={shake} animate={shake ? { x: [0, -10, 10, -6, 6, 0] } : undefined} transition={{ duration: 0.4 }}>
        <TileBuilder
          tiles={SAMPLE.tiles}
          value={value}
          onChange={(ids) => { setValue(ids); if (phase !== 'building') setMood('building') }}
          disabled={phase === 'correct'}
          answerLabel={t('sample.answer')}
          compact
        />
      </motion.div>

      <div className="sample-foot">
        <div className="sample-xp">
          <span className="small muted">{t('sample.xp')}</span>
          <ProgressBar value={Math.min(100, sampleXp)} label="Sample XP" tone="gold" />
          <XpPop amount={phase === 'correct' ? SAMPLE.xp : 0} trigger={pop} />
        </div>
        <div className="sample-live" aria-live="polite">
          {phase === 'correct' && (
            <div className="notice notice-ok">
              <strong>{t('feedback.excellent')}</strong> <span>&ldquo;Ich möchte einen Kaffee, bitte.&rdquo; {t('sample.correct')}</span>
            </div>
          )}
          {phase === 'wrong' && <div className="notice notice-warn"><strong>{t('feedback.almost')}</strong> <span>{t('sample.wrong')}</span></div>}
          <div className="sample-actions">
            {phase === 'correct' ? (
              <>
                <button type="button" className="btn btn-soft" onClick={reset}><RotateCcw size={18} aria-hidden /> {t('sample.again')}</button>
                <Link className="btn btn-go" to="/login">{t('sample.save')}</Link>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-go" disabled={value.length === 0} onClick={check}><Check size={20} aria-hidden /> {t('action.check_answer')}</button>
                {value.length > 0 && <button type="button" className="btn btn-ghost" onClick={reset}>{t('sample.clear')}</button>}
              </>
            )}
          </div>
        </div>
      </div>
      {phase === 'correct' && <Confetti />}
    </div>
  )
}
