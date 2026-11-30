import { Fragment, useRef, useState } from 'react'
import { Lightbulb, Play, Volume2 } from 'lucide-react'
import type { AnswerPayload, QuestionOut } from '../../api/types'
import { useI18n } from '../../i18n/i18n'
import { useSound } from '../../sound/sound'
import { ChoiceDeck } from './ChoiceDeck'
import { MatchingBoard } from './MatchingBoard'
import { TileBuilder } from './TileBuilder'
import { BLANK, blankCount, mediaUrl } from './helpers'

interface Props {
  question: QuestionOut
  answer: AnswerPayload | null
  onAnswer: (answer: AnswerPayload | null) => void
  disabled?: boolean
  eliminated?: ReadonlySet<string>
  outcome?: 'correct' | 'incorrect' | null
}

const TILE_TYPES = ['drag_drop', 'sentence_ordering', 'fill_blank']
const CHOICE_TYPES = ['multiple_choice', 'image_selection', 'listening']

/**
 * One component for every question type the backend serves. It only collects the learner's answer;
 * whether it is right is always decided by the server.
 */
export function QuestionInput({ question, answer, onAnswer, disabled, eliminated, outcome }: Props) {
  const { t } = useI18n()
  const { play } = useSound()
  const tap = () => play('tap')
  const promptImage = mediaUrl(question.prompt_image_ref)
  const promptId = `q-${question.id}`
  const inlineHint = TILE_TYPES.includes(question.type)
  const [showHint, setShowHint] = useState(false)

  return (
    <div className="question">
      {question.type === 'fill_blank' ? (
        <FillPrompt prompt={question.prompt} filled={filledTexts(question, answer)} id={promptId} />
      ) : (
        <h2 className="question-prompt" id={promptId}>{question.prompt}</h2>
      )}
      {question.hint && inlineHint && <p className="hint"><Lightbulb size={16} aria-hidden /> {question.hint}</p>}
      {question.hint && !inlineHint && (
        <div className="hint-box">
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={showHint} onClick={() => setShowHint((v) => !v)}>
            <Lightbulb size={16} aria-hidden /> {showHint ? t('ex.hint.hide') : t('ex.hint.show')}
          </button>
          {showHint && <p className="hint" role="note">{question.hint}</p>}
        </div>
      )}
      {promptImage && <img className="question-image" src={promptImage} alt="" loading="lazy" />}
      {question.type === 'listening' && <ListeningPanel src={mediaUrl(question.prompt_audio_ref)} />}

      {CHOICE_TYPES.includes(question.type) && (
        <ChoiceDeck
          question={question}
          answer={answer}
          disabled={disabled}
          eliminated={eliminated}
          outcome={outcome}
          promptId={promptId}
          onAnswer={(a) => {
            tap()
            onAnswer(a)
          }}
        />
      )}

      {TILE_TYPES.includes(question.type) && (
        <TileBuilder
          tiles={question.options.map((o) => ({ id: o.id, text: o.text }))}
          value={answer?.option_ids ?? []}
          maxTiles={question.type === 'fill_blank' ? blankCount(question.prompt) : undefined}
          disabled={disabled}
          answerLabel={question.type === 'fill_blank' ? t('ex.tiles.blanks') : t('ex.tiles.sentence')}
          onPlace={tap}
          onChange={(ids) => onAnswer(ids.length ? { option_ids: ids } : null)}
        />
      )}

      {question.type === 'matching' && (
        <MatchingBoard
          options={question.options}
          pairs={answer?.pairs ?? []}
          disabled={disabled}
          wrong={outcome === 'incorrect'}
          onPair={tap}
          onChange={(pairs) => onAnswer(pairs.length ? { pairs } : null)}
        />
      )}
    </div>
  )
}

function filledTexts(question: QuestionOut, answer: AnswerPayload | null): string[] {
  const byId = new Map(question.options.map((o) => [o.id, o.text]))
  return (answer?.option_ids ?? []).map((id) => byId.get(id) ?? '')
}

function FillPrompt({ prompt, filled, id }: { prompt: string; filled: string[]; id: string }) {
  const { t } = useI18n()
  const parts = prompt.split(BLANK)
  return (
    <h2 className="question-prompt fill-prompt" id={id}>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part}
          {i < parts.length - 1 && (
            <span className={`blank ${filled[i] ? 'is-filled' : ''}`} aria-label={filled[i] ? t('ex.blankFilled', { n: i + 1, text: filled[i] }) : t('ex.blank', { n: i + 1 })}>
              {filled[i] || ' '}
            </span>
          )}
        </Fragment>
      ))}
    </h2>
  )
}

function ListeningPanel({ src }: { src: string | null }) {
  const { t } = useI18n()
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  if (!src) {
    return (
      <div className="notice notice-warn" role="note">
        <Volume2 size={20} aria-hidden />
        <span>{t('ex.listening.na')}</span>
      </div>
    )
  }
  return (
    <div className="listen-panel">
      <audio ref={audio} src={src} preload="none" onPlay={() => setPlaying(true)} onEnded={() => setPlaying(false)} onPause={() => setPlaying(false)} aria-label={t('ex.listening.play')} />
      <button type="button" className="btn btn-teal btn-lg" onClick={() => { if (audio.current) { audio.current.currentTime = 0; void audio.current.play() } }}>
        <Play size={22} aria-hidden /> {playing ? t('ex.replay') : t('ex.listening.play')}
      </button>
      <div className={`eq ${playing ? 'is-on' : ''}`} aria-hidden>{Array.from({ length: 9 }, (_, i) => <i key={i} />)}</div>
    </div>
  )
}
