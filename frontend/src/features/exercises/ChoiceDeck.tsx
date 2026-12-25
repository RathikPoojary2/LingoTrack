import { motion } from 'motion/react'
import { Check, X } from 'lucide-react'
import type { AnswerPayload, QuestionOut } from '../../api/types'
import { useI18n } from '../../i18n/i18n'
import { useReducedMotion } from '../../ui/primitives'
import { wordGlyph, wordIcon } from '../../ui/scenes'
import { mediaUrl } from './helpers'

interface Props {
  question: QuestionOut
  answer: AnswerPayload | null
  onAnswer: (answer: AnswerPayload) => void
  disabled?: boolean
  /** Options the server already marked wrong for this question (kept ruled out on retry). */
  eliminated?: ReadonlySet<string>
  /** Server verdict for the currently selected option, once the answer was checked. */
  outcome?: 'correct' | 'incorrect' | null
  promptId: string
}

const KEYS = ['A', 'B', 'C', 'D', 'E', 'F']
type Layout = 'duel' | 'cards' | 'bubbles' | 'gallery'

export function pickLayout(question: QuestionOut): Layout {
  if (question.type === 'image_selection') return 'gallery'
  const longest = Math.max(...question.options.map((o) => o.text.length))
  if (question.options.length === 2) return 'duel'
  return longest > 26 ? 'bubbles' : 'cards'
}

/**
 * Single-choice questions as illustrated option cards instead of identical buttons: a two-way duel, trading cards
 * with keycaps and a contextual icon, speech bubbles for sentence answers, or a picture gallery. The server decides
 * what is right; this only shows what the learner picked, and which options the server already ruled out.
 */
export function ChoiceDeck({ question, answer, onAnswer, disabled, eliminated, outcome, promptId }: Props) {
  const { t } = useI18n()
  const reduce = useReducedMotion()
  const layout = pickLayout(question)
  const longest = Math.max(0, ...question.options.map((o) => o.text.length))
  const longCards = (layout === 'cards' || layout === 'gallery') && longest > 20
  return (
    <div className={`deck deck-${layout} ${longCards ? 'is-long' : ''}`} role="radiogroup" aria-labelledby={promptId}>
      {question.options.map((o, i) => {
        const selected = answer?.option_id === o.id
        const out = eliminated?.has(o.id) ?? false
        const Icon = layout === 'cards' || layout === 'duel' ? wordIcon(o.text) : null
        const glyph = Icon ? null : layout === 'cards' || layout === 'duel' ? wordGlyph(o.text) : null
        const img = mediaUrl(o.image_ref)
        const state = selected && outcome ? (outcome === 'correct' ? 'is-correct' : 'is-wrong') : ''
        return (
          <div key={o.id} className="deck-slot">
            {layout === 'duel' && i === 1 && <span className="burst deck-vs" aria-hidden>{t('ex.choice.vs')}</span>}
            <motion.button
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={t('ex.choice.key', { key: KEYS[i], text: o.text }) + (out ? `, ${t('ex.choice.eliminated')}` : '')}
              disabled={disabled || out}
              className={`opt opt-${layout} hue-${i % 4} ${selected ? 'is-selected' : ''} ${state} ${out ? 'is-out' : ''}`}
              initial={reduce ? false : { opacity: 0, y: 14, rotate: i % 2 ? 1.2 : -1.2 }}
              animate={{ opacity: 1, y: selected ? -6 : 0, rotate: selected && !reduce ? (i % 2 ? 1.2 : -1.2) : 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 26, delay: reduce ? 0 : i * 0.05 }}
              whileTap={reduce || out ? undefined : { scale: 0.96 }}
              onClick={() => onAnswer({ option_id: o.id })}
            >
              <span className="opt-key" aria-hidden>{KEYS[i]}</span>
              {(Icon || glyph) && (
                <span className="opt-art" aria-hidden>
                  {Icon ? <Icon size={34} /> : <span className="opt-initial">{glyph}</span>}
                </span>
              )}
              {img && <img className="opt-img" src={img} alt="" loading="lazy" />}
              <span className="opt-text">{o.text}</span>
              {state === 'is-correct' && <Check className="opt-badge" size={26} aria-hidden />}
              {(state === 'is-wrong' || out) && <X className="opt-badge" size={26} aria-hidden />}
            </motion.button>
          </div>
        )
      })}
    </div>
  )
}
