import { useLayoutEffect, useRef, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { Link2, Lock } from 'lucide-react'
import type { MatchPair, OptionOut } from '../../api/types'
import { useI18n } from '../../i18n/i18n'
import { wordIcon } from '../../ui/scenes'

interface Props {
  options: OptionOut[]
  pairs: MatchPair[]
  onChange: (pairs: MatchPair[]) => void
  disabled?: boolean
  onPair?: () => void
  /** Set after the server said the answer was wrong (no per-pair verdict exists, so the note is general). */
  wrong?: boolean
}

/** Colour + letter per pair so a link is never signalled by colour alone. */
const MARKS = [
  { color: '#a78bfa', glyph: 'A' },
  { color: '#2dd4bf', glyph: 'B' },
  { color: '#ffd43b', glyph: 'C' },
  { color: '#fb7185', glyph: 'D' },
  { color: '#38bdf8', glyph: 'E' },
  { color: '#a3e635', glyph: 'F' },
  { color: '#fb923c', glyph: 'G' },
  { color: '#e879f9', glyph: 'H' },
]
type Mark = (typeof MARKS)[number]

function Card({
  option,
  side,
  mark,
  selected,
  waiting,
  disabled,
  onTap,
  setRef,
}: {
  option: OptionOut
  side: 'left' | 'right'
  mark: Mark | null
  selected: boolean
  waiting: boolean
  disabled?: boolean
  onTap: () => void
  setRef: (el: HTMLElement | null) => void
}) {
  const { t } = useI18n()
  const drag = useDraggable({ id: option.id, disabled: disabled || side !== 'left' })
  const drop = useDroppable({ id: option.id, disabled: disabled || side !== 'right' })
  const Icon = wordIcon(option.text)
  return (
    <button
      type="button"
      ref={(el) => {
        setRef(el)
        if (side === 'left') drag.setNodeRef(el)
        else drop.setNodeRef(el)
      }}
      className={`mcard mcard-${side} ${selected ? 'is-selected' : ''} ${mark ? 'is-linked' : ''} ${drop.isOver || waiting ? 'is-target' : ''} ${drag.isDragging ? 'tile-ghost' : ''}`}
      style={
        mark || drag.isDragging
          ? ({
              ...(mark ? { '--mark': mark.color } : {}),
              ...(drag.isDragging ? { touchAction: 'none' } : {}),
            } as React.CSSProperties)
          : undefined
      }
      disabled={disabled}
      onClick={onTap}
      {...(side === 'left' ? drag.attributes : {})}
      {...(side === 'left' ? drag.listeners : {})}
    >
      {side === 'left' && Icon && <Icon size={22} aria-hidden className="mcard-icon" />}
      <span className="mcard-text">{option.text}</span>
      {mark && (
        <span className="mcard-mark" aria-hidden>
          <Lock size={13} /> {mark.glyph}
        </span>
      )}
      {mark && <span className="sr-only"> ({t('ex.match.paired', { mark: mark.glyph })})</span>}
      {selected && <span className="sr-only"> ({t('ex.match.selected')})</span>}
    </button>
  )
}

/**
 * Matching game: cards in the learning language on the left, meanings on the right. Tap a card then its partner, or drag a card across.
 * A linked pair locks in with a glowing line; tap a linked card to unlink. The answer is the list of pairs and the server
 * decides whether it is right, so no per-pair verdict is faked before submitting.
 */
export function MatchingBoard({ options, pairs, onChange, disabled, onPair, wrong }: Props) {
  const { t } = useI18n()
  const left = options.filter((o) => o.side === 'left')
  const right = options.filter((o) => o.side === 'right')
  const [selected, setSelected] = useState<string | null>(null)
  const [dragging, setDragging] = useState<OptionOut | null>(null)
  const board = useRef<HTMLDivElement>(null)
  const refs = useRef(new Map<string, HTMLElement>())
  const [lines, setLines] = useState<{ d: string; color: string; key: string }[]>([])
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 130, tolerance: 8 } }),
  )

  const markFor = (pair: MatchPair | undefined): Mark | null => (pair ? MARKS[pairs.indexOf(pair) % MARKS.length] : null)
  const pairOfLeft = (id: string) => pairs.find((p) => p.left_id === id)
  const pairOfRight = (id: string) => pairs.find((p) => p.right_id === id)

  // Draw a curved connector between the two cards of every linked pair (measured after layout and on resize).
  useLayoutEffect(() => {
    const measure = () => {
      const root = board.current?.getBoundingClientRect()
      if (!root) return
      setLines(
        pairs.flatMap((p, i) => {
          const a = refs.current.get(p.left_id)?.getBoundingClientRect()
          const b = refs.current.get(p.right_id)?.getBoundingClientRect()
          if (!a || !b) return []
          const x1 = a.right - root.left
          const y1 = a.top + a.height / 2 - root.top
          const x2 = b.left - root.left
          const y2 = b.top + b.height / 2 - root.top
          const mid = (x1 + x2) / 2
          return [{ d: `M${x1} ${y1} C${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`, color: MARKS[i % MARKS.length].color, key: `${p.left_id}-${p.right_id}` }]
        }),
      )
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    if (board.current) ro.observe(board.current)
    return () => ro.disconnect()
  }, [pairs, options])

  const link = (leftId: string, rightId: string) => {
    const next = pairs.filter((p) => p.left_id !== leftId && p.right_id !== rightId)
    next.push({ left_id: leftId, right_id: rightId })
    onChange(next)
    setSelected(null)
    onPair?.()
  }
  const tapLeft = (id: string) => {
    if (disabled) return
    if (pairOfLeft(id)) {
      onChange(pairs.filter((p) => p.left_id !== id))
      setSelected(null)
    } else setSelected((cur) => (cur === id ? null : id))
  }
  const tapRight = (id: string) => {
    if (disabled) return
    const existing = pairOfRight(id)
    if (selected) link(selected, id)
    else if (existing) onChange(pairs.filter((p) => p !== existing))
  }
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null)
    if (disabled || !e.over) return
    const rightId = String(e.over.id)
    if (right.some((r) => r.id === rightId)) link(String(e.active.id), rightId)
  }

  return (
    <DndContext
      sensors={sensors}
      onDragStart={(e) => setDragging(left.find((l) => l.id === e.active.id) ?? null)}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragging(null)}
    >
      <div className="match-head">
        <p className="muted small" id="match-help">{t('ex.match.help')}</p>
        <div className="match-pips" role="status" aria-label={t('ex.match.progress', { n: pairs.length, total: left.length })}>
          <Link2 size={18} aria-hidden />
          {left.map((l, i) => <i key={l.id} className={i < pairs.length ? 'is-on' : ''} />)}
          <span className="small">{pairs.length}/{left.length}</span>
        </div>
      </div>
      <div className="match-board" ref={board} aria-describedby="match-help">
        <svg className="match-lines" aria-hidden focusable="false">
          {lines.map((l) => (
            <path key={l.key} d={l.d} fill="none" stroke={l.color} strokeWidth="6" strokeLinecap="round" className="match-line" />
          ))}
        </svg>
        <div className="match-col" role="group" aria-label={t('ex.match.left')}>
          {left.map((o) => (
            <Card key={o.id} option={o} side="left" mark={markFor(pairOfLeft(o.id))} selected={selected === o.id} waiting={false} disabled={disabled} onTap={() => tapLeft(o.id)} setRef={(el) => { if (el) refs.current.set(o.id, el) }} />
          ))}
        </div>
        <div className="match-col" role="group" aria-label={t('ex.match.right')}>
          {right.map((o) => (
            <Card key={o.id} option={o} side="right" mark={markFor(pairOfRight(o.id))} selected={false} waiting={selected !== null && !pairOfRight(o.id)} disabled={disabled} onTap={() => tapRight(o.id)} setRef={(el) => { if (el) refs.current.set(o.id, el) }} />
          ))}
        </div>
      </div>
      {wrong && <div className="notice notice-warn" role="note">{t('ex.match.wrongNote')}</div>}
      <DragOverlay>{dragging ? <span className="mcard mcard-left tile-overlay">{dragging.text}</span> : null}</DragOverlay>
    </DndContext>
  )
}
