import { useState } from 'react'
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { RotateCcw, Undo2 } from 'lucide-react'
import { useI18n } from '../../i18n/i18n'
import { useReducedMotion } from '../../ui/primitives'

export interface Tile {
  id: string
  text: string
}

interface Props {
  tiles: Tile[]
  /** Ordered ids currently placed in the answer line. */
  value: string[]
  onChange: (ids: string[]) => void
  disabled?: boolean
  /** Fill-in-the-blank questions limit how many tiles can be placed (one per blank). */
  maxTiles?: number
  answerLabel?: string
  onPlace?: () => void
  /** Hide the undo/reset controls and the help line (used by the landing sample, which has its own). */
  compact?: boolean
}

const BANK = 'bank-zone'
const ANSWER = 'answer-zone'

function DragTile({ tile, disabled, onTap, label }: { tile: Tile; disabled?: boolean; onTap: () => void; label: string }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: tile.id, disabled })
  return (
    <button
      type="button"
      ref={setNodeRef}
      style={isDragging ? { touchAction: 'none' } : undefined}
      className={`tile ${isDragging ? 'tile-ghost' : ''}`}
      disabled={disabled}
      onClick={onTap}
      {...attributes}
      {...listeners}
      aria-label={label}
    >
      {tile.text}
    </button>
  )
}

function SortTile({ tile, disabled, onTap, label }: { tile: Tile; disabled?: boolean; onTap: () => void; label: string }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: tile.id, disabled })
  return (
    <button
      type="button"
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, ...(isDragging ? { touchAction: 'none' } : {}) }}
      className={`tile tile-placed ${isDragging ? 'tile-ghost' : ''}`}
      disabled={disabled}
      onClick={onTap}
      {...attributes}
      {...listeners}
      aria-label={label}
    >
      {tile.text}
    </button>
  )
}

/**
 * Sentence building with word tiles. Drag tiles into the answer line, reorder them, or drag them back; or just tap: tap a
 * bank tile to place it and a placed tile to take it back (works with keyboard and screen readers, every tile is a button).
 * Undo removes the last tile, Reset clears the line. The server marks the answer; nothing is compared here.
 */
export function TileBuilder({ tiles, value, onChange, disabled, maxTiles, answerLabel, onPlace, compact }: Props) {
  const { t } = useI18n()
  const reduce = useReducedMotion()
  const [activeId, setActiveId] = useState<string | null>(null)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 130, tolerance: 8 } }),
  )
  const byId = new Map(tiles.map((x) => [x.id, x]))
  const placed = value.map((id) => byId.get(id)).filter((x): x is Tile => !!x)
  const bank = tiles.filter((x) => !value.includes(x.id))
  const full = maxTiles !== undefined && value.length >= maxTiles
  const active = activeId ? byId.get(activeId) : undefined

  const add = (id: string, at?: number) => {
    if (disabled || full || value.includes(id)) return
    const next = [...value]
    next.splice(at ?? next.length, 0, id)
    onChange(next)
    onPlace?.()
  }
  const remove = (id: string) => {
    if (disabled) return
    onChange(value.filter((v) => v !== id))
  }

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id))
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null)
    if (disabled || !e.over) return
    const aid = String(e.active.id)
    const oid = String(e.over.id)
    if (value.includes(aid)) {
      if (oid === BANK || bank.some((x) => x.id === oid)) return remove(aid)
      const from = value.indexOf(aid)
      const to = oid === ANSWER ? value.length - 1 : value.indexOf(oid)
      if (to >= 0 && to !== from) onChange(arrayMove(value, from, to))
      return
    }
    if (oid === ANSWER) return add(aid)
    const at = value.indexOf(oid)
    if (at >= 0) add(aid, at)
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
      <AnswerLine label={answerLabel ?? t('ex.tiles.sentence')} slots={maxTiles}>
        <SortableContext items={value} strategy={rectSortingStrategy}>
          {placed.map((tile, i) => (
            <SortTile key={tile.id} tile={tile} disabled={disabled} onTap={() => remove(tile.id)} label={t('ex.tiles.remove', { n: i + 1, text: tile.text })} />
          ))}
        </SortableContext>
        {maxTiles !== undefined &&
          Array.from({ length: Math.max(0, maxTiles - placed.length) }, (_, i) => <span key={`slot-${i}`} className="tile-slot" aria-hidden />)}
      </AnswerLine>
      {!compact && (
        <div className="tile-tools">
          <p className="muted small">{t('ex.tiles.help')}</p>
          <div className="row">
            <button type="button" className="btn btn-soft btn-sm" disabled={disabled || value.length === 0} onClick={() => onChange(value.slice(0, -1))}>
              <Undo2 size={16} aria-hidden /> {t('ex.tiles.undo')}
            </button>
            <button type="button" className="btn btn-soft btn-sm" disabled={disabled || value.length === 0} onClick={() => onChange([])}>
              <RotateCcw size={16} aria-hidden /> {t('ex.tiles.reset')}
            </button>
          </div>
        </div>
      )}
      <WordBank label={t('ex.tiles.bank')}>
        {bank.map((tile) => (
          <DragTile key={tile.id} tile={tile} disabled={disabled || full} onTap={() => add(tile.id)} label={t('ex.tiles.add', { text: tile.text })} />
        ))}
        {bank.length === 0 && <span className="muted small">{t('ex.tiles.empty')}</span>}
      </WordBank>
      <DragOverlay dropAnimation={reduce ? null : undefined}>{active ? <span className="tile tile-overlay">{active.text}</span> : null}</DragOverlay>
    </DndContext>
  )
}

function AnswerLine({ label, slots, children }: { label: string; slots?: number; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: ANSWER })
  return (
    <div ref={setNodeRef} className={`answer-line ${isOver ? 'is-over' : ''}`} role="group" aria-label={label} data-slots={slots}>
      {children}
    </div>
  )
}

function WordBank({ label, children }: { label: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: BANK })
  return (
    <div ref={setNodeRef} className={`word-bank ${isOver ? 'is-over' : ''}`} role="group" aria-label={label}>
      {children}
    </div>
  )
}
