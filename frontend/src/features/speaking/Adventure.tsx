import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Check, Compass, Flame, Info, Map as MapIcon, MessagesSquare, Mic, ScrollText, Sparkles, Swords, Users, X } from 'lucide-react'
import type { SpeakingAdventure, SpeakingCharacter, SpeakingLocation, SpeakingQuest } from '../../api/types'
import { useI18n } from '../../i18n/i18n'
import { registerBackOverlay } from '../../platform/nativeLifecycle'
import { useReducedMotion } from '../../ui/primitives'
import { Guard } from '../../ui/three/Showcase3D'
import { useRenderer } from '../../ui/three/graphics'
import { CharacterPortrait } from './CharacterPortrait'
import { useAnyArtMissing } from './characterArt'

export type Area = 'map' | 'free' | 'quests' | 'journal' | 'characters'
export const AREAS: Area[] = ['map', 'free', 'quests', 'journal', 'characters']

/** The first clause of a personality text as a short trait line: "confident, witty and ambitious; he respects..." becomes "Confident · witty · ambitious". */
export function traits(personality: string): string {
  const parts = personality.split(';')[0].split(/,\s*|\s+and\s+/).map((p) => p.trim()).filter(Boolean)
  return parts.map((p, i) => (i === 0 ? p.charAt(0).toUpperCase() + p.slice(1) : p)).join(' · ')
}

const AREA_ICONS = { map: Compass, free: MessagesSquare, quests: Swords, journal: ScrollText, characters: Users }

/** The five speaking areas inside the existing Speaking route (no separate shell): a floating glass navigation, the current area glowing. */
export function AreaNav({ area, onSelect }: { area: Area; onSelect: (a: Area) => void }) {
  const { t } = useI18n()
  const navRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const active = navRef.current?.querySelector<HTMLElement>('.sp-area.is-current')
    if (active && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'nearest' })
    }
  }, [area])
  const labels: Record<Area, string> = {
    map: t('speak.area.map'), free: t('speak.area.free'), quests: t('speak.area.quests'), journal: t('speak.area.journal'), characters: t('speak.area.characters'),
  }
  return (
    <nav ref={navRef} className="sp-areas sk-glass" aria-label={t('speak.area.label')}>
      {AREAS.map((a) => {
        const Icon = AREA_ICONS[a]
        return (
          <button key={a} type="button" className={`sp-area ${a === area ? 'is-current' : ''}`} aria-current={a === area ? 'page' : undefined} onClick={() => onSelect(a)}>
            <Icon size={16} aria-hidden /> <span>{labels[a]}</span>
          </button>
        )
      })}
    </nav>
  )
}

/* ------------------------------------------------------------------------------------------------------------- the floating islands */
/** One floating island with its landmark, drawn as a small shaded SVG (same style for all five). */
function IslandArt({ id }: { id: string }) {
  const u = useId().replace(/:/g, '')
  const g = (n: string) => `${u}${n}`
  return (
    <svg className="sk-island-art" viewBox="0 0 180 150" aria-hidden focusable="false">
      <defs>
        <linearGradient id={g('top')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#9cf0c3" /><stop offset="1" stopColor="#3fb487" /></linearGradient>
        <linearGradient id={g('rock')} x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stopColor="#8d86d6" /><stop offset="1" stopColor="#3f3a7d" /></linearGradient>
        <radialGradient id={g('glow')} cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#8ff7e8" stopOpacity="0.85" /><stop offset="1" stopColor="#42d6c2" stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx="90" cy="142" rx="44" ry="6" fill="#123b70" opacity="0.18" />
      <path d="M22 76 Q26 112 62 124 Q78 140 90 146 Q102 140 118 124 Q154 112 158 76Z" fill={`url(#${g('rock')})`} />
      <path d="M52 100 L48 118 L56 112Z M120 104 L126 124 L132 108Z M90 118 L86 136 L96 128Z" fill="#8ff7e8" opacity="0.8" />
      <ellipse cx="90" cy="76" rx="68" ry="20" fill={`url(#${g('top')})`} />
      <ellipse cx="74" cy="70" rx="30" ry="6" fill="#fff" opacity="0.22" />
      {id === 'village' && (
        <g>
          <path d="M40 74 h26 v-20 l-13 -12 l-13 12z" fill="#fbe9c8" /><path d="M36 56 l17 -16 l17 16z" fill="#d6564a" /><rect x="49" y="62" width="8" height="12" fill="#6b4630" />
          <path d="M78 76 h22 v-16 l-11 -10 l-11 10z" fill="#fff4d8" /><path d="M74 62 l15 -14 l15 14z" fill="#3f9fb8" />
          <path d="M108 76 h20 v-14 l-10 -9 l-10 9z" fill="#fbe9c8" /><path d="M104 64 l14 -13 l14 13z" fill="#e0a63c" />
          <circle cx="136" cy="62" r="10" fill="#2f9a6b" /><rect x="134" y="66" width="4" height="10" fill="#6b4630" />
          <circle cx="62" cy="64" r="9" fill={`url(#${g('glow')})`} />
        </g>
      )}
      {id === 'harbour' && (
        <g>
          <rect x="78" y="40" width="16" height="36" fill="#f4f0e6" /><rect x="78" y="50" width="16" height="7" fill="#d6564a" /><rect x="78" y="62" width="16" height="7" fill="#d6564a" />
          <path d="M74 40 h24 l-12 -14z" fill="#d6564a" /><circle cx="86" cy="34" r="14" fill={`url(#${g('glow')})`} />
          <path d="M112 78 h34 l-6 10 h-22z" fill="#7a4e33" /><path d="M128 54 v24 M128 56 l16 14 h-16z" stroke="#fff" strokeWidth="2" fill="#fff" />
          <path d="M30 84 q8 -5 16 0 t16 0" stroke="#bff1ff" strokeWidth="2.4" fill="none" />
        </g>
      )}
      {id === 'academy' && (
        <g>
          <rect x="46" y="52" width="88" height="24" fill="#f4efe6" /><path d="M42 52 h96 l-48 -18z" fill="#d6b66a" />
          {[56, 72, 88, 104, 120].map((x) => <rect key={x} x={x} y="54" width="6" height="22" fill="#fff" />)}
          <circle cx="90" cy="46" r="5" fill="#8ff7e8" /><path d="M90 32 v-12 l12 4 l-12 4" fill="#d6564a" stroke="#d6564a" />
          <rect x="70" y="66" width="40" height="10" rx="2" fill="#6f78c8" opacity="0.7" />
        </g>
      )}
      {id === 'forest' && (
        <g>
          {[[48, 74, 1], [76, 70, 1.25], [108, 72, 1.1], [132, 74, 0.9]].map(([x, y, s], i) => (
            <g key={i} transform={`translate(${x} ${y}) scale(${s})`}>
              <rect x="-2" y="-4" width="4" height="10" fill="#6b4630" /><path d="M-13 -2 l13 -26 l13 26z" fill="#1f8a6a" /><path d="M-10 -14 l10 -20 l10 20z" fill="#35b88a" />
            </g>
          ))}
          <circle cx="62" cy="62" r="4" fill="#bffcf2" /><circle cx="98" cy="54" r="5" fill="#bffcf2" /><circle cx="120" cy="64" r="3.4" fill="#bffcf2" />
          <circle cx="98" cy="54" r="13" fill={`url(#${g('glow')})`} />
        </g>
      )}
      {id === 'citadel' && (
        <g>
          <rect x="52" y="48" width="76" height="28" fill="#6c3a4a" /><rect x="44" y="40" width="18" height="36" fill="#8f4a5c" /><rect x="118" y="40" width="18" height="36" fill="#8f4a5c" /><rect x="80" y="34" width="20" height="42" fill="#a65a6c" />
          <path d="M40 40 l13 -14 l13 14z M114 40 l13 -14 l13 14z M76 34 l14 -18 l14 18z" fill="#d6564a" />
          <rect x="84" y="56" width="12" height="20" rx="6" fill="#1d1a33" />
          <path d="M138 52 q14 -16 24 -4 q-8 2 -10 8 q4 6 -2 12 q-8 -10 -12 -16z" fill="#d6564a" /><circle cx="154" cy="52" r="1.6" fill="#fff" />
          <circle cx="150" cy="60" r="12" fill="#ff9a3c" opacity="0.35" />
        </g>
      )}
    </svg>
  )
}

/** Where each island floats on the flat map, in percent of the map box (desktop). The 3D map lays its islands out from the same numbers. On small screens the islands simply stack. */
const SPOTS: Record<string, { x: number; y: number }> = {
  village: { x: 13, y: 64 }, harbour: { x: 33, y: 30 }, academy: { x: 52, y: 62 }, forest: { x: 72, y: 28 }, citadel: { x: 88, y: 60 },
}

const IslandWorld3D = lazy(() => import('./IslandWorld3D'))

/** True from tablet-landscape width up, where the 3D map has room for five islands side by side. */
function useWideScreen(): boolean {
  const query = '(min-width: 900px)'
  const [wide, setWide] = useState(() => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false))
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(query)
    const on = () => setWide(mq.matches)
    on()
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  return wide
}

/** The map: five floating islands joined by a glowing dotted path, with a glass panel for the selected one. Open to everyone: the island that
 *  matches the saved level is highlighted, nothing is locked, and no progress is invented (the markers show how many quests wait there).
 *  With WebGL it is a 3D scene (React Three Fiber, loaded on demand); without it, or if the scene fails, it is the flat SVG map. */
export function AdventureMap({
  adventure, onOpen, onFree, onStart,
}: { adventure: SpeakingAdventure; onOpen: (locationId: string) => void; onFree: () => void; onStart?: (q: SpeakingQuest) => void }) {
  const { t } = useI18n()
  const reduce = useReducedMotion()
  const renderer = useRenderer()
  const [failed3d, setFailed3d] = useState(false)
  const wide = useWideScreen()
  const use3d = renderer === 'webgl' && !failed3d && wide // phones and small tablets keep the flat map, whose islands stack to fit
  const [selectedId, setSelectedId] = useState(adventure.recommended_location)
  const selected = adventure.locations.find((l) => l.id === selectedId) ?? adventure.locations[0]
  const byId = new Map(adventure.characters.map((c) => [c.id, c]))
  const path = adventure.locations.map((l) => SPOTS[l.id]).filter(Boolean)
  const d = path.reduce((acc, p, i) => (i === 0 ? `M ${p.x} ${p.y + 6}` : `${acc} C ${(path[i - 1].x + p.x) / 2} ${path[i - 1].y + 6}, ${(path[i - 1].x + p.x) / 2} ${p.y + 6}, ${p.x} ${p.y + 6}`), '')
  const spots = adventure.locations.flatMap((l) => (SPOTS[l.id] ? [{ id: l.id, name: l.name, count: l.quests.length, here: l.recommended, ...SPOTS[l.id] }] : []))
  const flat = (
    <>
      <div className="sk-world-sky" aria-hidden><i /><i /><i /><i /></div>
      <svg className="sk-world-path" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden focusable="false">
        <path d={d} fill="none" stroke="rgba(66,214,194,0.28)" strokeWidth="2.4" vectorEffect="non-scaling-stroke" strokeLinecap="round" />
        <path d={d} fill="none" stroke="#bffcf2" strokeWidth="1.6" strokeDasharray="1 5" vectorEffect="non-scaling-stroke" strokeLinecap="round" className="sk-path-flow" />
      </svg>
    </>
  )
  return (
    <section className="ad-map" aria-labelledby="map-h">
      <header className="sk-head">
        <h1 id="map-h">{t('speak.map.title')}</h1>
        <p>{t('speak.map.lead')}</p>
      </header>

      <div className={`sk-world sk-glass ${use3d ? 'is-3d' : ''}`} data-renderer={use3d ? 'webgl' : 'svg'}>
        {use3d ? (
          <Guard fallback={flat} onError={() => setFailed3d(true)}>
            <Suspense fallback={flat}>
              <IslandWorld3D spots={spots} selected={selected.id} onSelect={setSelectedId} animate={!reduce} onFail={() => setFailed3d(true)} />
            </Suspense>
          </Guard>
        ) : flat}
        <ol className={`sk-islands ${use3d ? 'sk-islands-3d' : ''}`}>
          {adventure.locations.map((loc, i) => {
            const spot = SPOTS[loc.id] ?? { x: 50, y: 50 }
            return (
              <li key={loc.id} className={`sk-island sk-island-${loc.id} ${loc.recommended ? 'is-here' : ''} ${selected.id === loc.id ? 'is-selected' : ''}`} style={{ ['--x' as string]: `${spot.x}%`, ['--y' as string]: `${spot.y}%`, ['--d' as string]: `${i * 0.6}s` }}>
                <button
                  type="button"
                  className="sk-island-btn"
                  aria-pressed={selected.id === loc.id}
                  aria-label={`${loc.name}. ${t('speak.map.levels', { from: loc.level_from, to: loc.level_to })}. ${t('speak.map.quests', { n: loc.quests.length })}`}
                  onClick={() => setSelectedId(loc.id)}
                >
                  <span className="sk-marker" aria-hidden>{loc.quests.length}</span>
                  {loc.recommended && <span className="sk-star" aria-hidden><Sparkles size={14} /></span>}
                  <IslandArt id={loc.id} />
                  <span className="sk-island-name">{loc.name}</span>
                </button>
              </li>
            )
          })}
        </ol>
        <p className="sk-legend"><span className="sk-marker sk-marker-sm" aria-hidden>5</span> {t('speak.map.legend')}</p>
      </div>

      <section className="sk-panel sk-glass" aria-label={t('speak.map.selected', { name: selected.name })}>
        <div className="sk-panel-head">
          <div>
            <h2>{selected.name}</h2>
            <p className="sk-meta">{selected.tagline} &middot; {t('speak.map.levels', { from: selected.level_from, to: selected.level_to })}</p>
          </div>
          {selected.recommended && <span className="sk-chip sk-chip-gold"><Sparkles size={13} aria-hidden /> {t('speak.map.recommended')}</span>}
        </div>
        <p>{selected.description}</p>
        <ul className="sk-panel-quests" aria-label={t('speak.map.quests.list')}>
          {selected.quests.map((q) => {
            const c = byId.get(q.character_id)
            return (
              <li key={q.id}>
                {c && <CharacterPortrait avatar={c.avatar} size={34} />}
                <span className="sk-pq-text"><strong>{q.title}</strong><span className="sk-meta">{t('speak.quest.difficulty', { level: q.level })}</span></span>
                {onStart && <button type="button" className="sk-btn-sm" onClick={() => onStart(q)} aria-label={`${t('speak.quest.start')}: ${q.title}`}>{t('speak.quest.start')}</button>}
              </li>
            )
          })}
        </ul>
        <div className="sk-panel-actions">
          <button type="button" className="btn btn-go" onClick={() => onOpen(selected.id)}><MapIcon size={16} aria-hidden /> {t('speak.map.open')}</button>
          <button type="button" className="btn btn-soft" onClick={onFree}><Mic size={16} aria-hidden /> {t('speak.map.free.go')}</button>
        </div>
        <p className="sk-meta">{t('speak.map.free')} {t('speak.map.note')}</p>
      </section>
    </section>
  )
}

/* ------------------------------------------------------------------------------------------------------------- missions and cast */
/** A mission poster: the character's whole picture beside the quest name and description, then the goals, the reward and a Start action. */
export function QuestCard({ quest, character, onStart, location }: { quest: SpeakingQuest; character: SpeakingCharacter | undefined; onStart: (q: SpeakingQuest) => void; location?: SpeakingLocation }) {
  const { t } = useI18n()
  return (
    <article className={`sk-poster sk-m-${quest.location_id}`} aria-labelledby={`quest-${quest.id}`}>
      <div className="sk-poster-top">
        <div className="sk-poster-art">
          {character && <CharacterPortrait avatar={character.avatar} size={132} bare />}
          <span className="sk-xp">+{quest.reward.xp} XP</span>
        </div>
        <div className="sk-poster-head">
          {location && <p className="sk-kicker">{location.name}</p>}
          <h3 id={`quest-${quest.id}`}>{quest.title}</h3>
          <p className="sk-poster-meta">{t('speak.quest.difficulty', { level: quest.level })}{character ? ` · ${t('speak.quest.with', { name: character.name })}` : ''}</p>
          <p className="sk-poster-text">{quest.description}</p>
        </div>
      </div>
      <div className="sk-poster-body">
        <h4 className="sk-sub">{t('speak.quest.objectives')}</h4>
        <ul className="sk-goals">{quest.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
        <p className="sk-poster-topics">{t('speak.quest.topics', { topics: quest.vocabulary_topics.join(', ') })}</p>
        <footer className="sk-poster-foot">
          <span className="sk-reward">{t('speak.quest.reward', { xp: quest.reward.xp })}</span>
          <button type="button" className="sk-talk sk-start" onClick={() => onStart(quest)}><Flame size={16} aria-hidden /> {t('speak.quest.start')}</button>
        </footer>
      </div>
    </article>
  )
}

/** Quests grouped by land, with a filter for one land. */
export function QuestBoard({
  adventure, locationId, onLocation, onStart,
}: { adventure: SpeakingAdventure; locationId: string; onLocation: (id: string) => void; onStart: (q: SpeakingQuest) => void }) {
  const { t } = useI18n()
  const shown: SpeakingLocation[] = locationId === 'all' ? adventure.locations : adventure.locations.filter((l) => l.id === locationId)
  const byId = new Map(adventure.characters.map((c) => [c.id, c]))
  return (
    <section className="ad-quests" aria-labelledby="quests-h">
      <header className="sk-head">
        <h1 id="quests-h">{t('speak.quests.title')}</h1>
        <p>{t('speak.quests.lead')}</p>
        <p className="sk-meta">{t('speak.quest.checked')}</p>
      </header>
      <div className="ad-filter" role="group" aria-label={t('speak.quests.filter')}>
        {[{ id: 'all', name: t('speak.quests.all') }, ...adventure.locations.map((l) => ({ id: l.id, name: l.name }))].map((l) => (
          <button key={l.id} type="button" className={`ad-pill ${locationId === l.id ? 'is-current' : ''}`} aria-pressed={locationId === l.id} onClick={() => onLocation(l.id)}>{l.name}</button>
        ))}
      </div>
      {shown.map((loc) => (
        <section key={loc.id} className="ad-quest-land" aria-labelledby={`land-${loc.id}`}>
          <h2 id={`land-${loc.id}`}>{loc.name} <span className="sk-meta">{t('speak.map.levels', { from: loc.level_from, to: loc.level_to })}</span></h2>
          <div className="sk-mission-grid">
            {loc.quests.map((q) => <QuestCard key={q.id} quest={q} character={byId.get(q.character_id)} location={loc} onStart={onStart} />)}
          </div>
        </section>
      ))}
    </section>
  )
}

/** The cast as one continuous scene. Each character shows only a name, a role, a level range and a Talk button; the rest (description, traits, topics,
 *  voice) opens over the picture from a small About button, one at a time, so the screen stays calm. Choosing one starts a free conversation. */
export function CharacterCollection({ characters, onTalk }: { characters: SpeakingCharacter[]; onTalk: (c: SpeakingCharacter) => void }) {
  const { t } = useI18n()
  const artMissing = useAnyArtMissing()
  const [openId, setOpenId] = useState<string | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenId(null) }
    document.addEventListener('keydown', onKey)
    const unregisterOverlay = openId ? registerBackOverlay(() => setOpenId(null)) : null
    return () => {
      document.removeEventListener('keydown', onKey)
      unregisterOverlay?.()
    }
  }, [openId])
  return (
    <section className="ad-cast" aria-labelledby="cast-h">
      <header className="sk-head">
        <h1 id="cast-h">{t('speak.chars.title')}</h1>
        <p>{t('speak.chars.lead')}</p>
      </header>
      <ul className="sk-lineup">
        {characters.map((c) => {
          const open = openId === c.id
          return (
            <li key={c.id} className={`sk-fig sk-fig-${c.avatar} ${open ? 'is-open' : ''}`}>
              <div className="sk-fig-art">
                <CharacterPortrait avatar={c.avatar} size={252} bare />
                <button
                  type="button"
                  className="sk-info-btn"
                  aria-expanded={open}
                  aria-controls={`info-${c.id}`}
                  aria-label={open ? t('speak.chars.details.close') : t('speak.chars.details', { name: c.name })}
                  onClick={() => setOpenId(open ? null : c.id)}
                >
                  {open ? <X size={16} aria-hidden /> : <Info size={16} aria-hidden />}
                </button>
                {open && (
                  <div id={`info-${c.id}`} className="sk-fig-info" role="region" aria-label={t('speak.chars.details', { name: c.name })}>
                    <p className="sk-fig-traits" aria-label={t('speak.chars.personality')}>{traits(c.personality)}</p>
                    <p className="sk-fig-text">{c.description}</p>
                    <div className="sk-topics" role="group" aria-label={t('speak.chars.topics')}>
                      {c.topics.map((topic) => <span key={topic} className="sk-chip">{topic}</span>)}
                    </div>
                    <p className="sk-fig-meta">{t('speak.chars.levels', { from: c.min_level, to: c.max_level })} &middot; {t('speak.chars.voice', { voice: c.voice })}</p>
                  </div>
                )}
              </div>
              <div className="sk-fig-body">
                <h2>{c.name}</h2>
                <p className="sk-fig-role">{c.title}</p>
                <span className="sk-fig-levels">{t('speak.chars.levels.short', { from: c.min_level, to: c.max_level })}</span>
                <button type="button" className="sk-talk" onClick={() => onTalk(c)} aria-label={t('speak.chars.talk', { name: c.name })}>
                  <Mic size={16} aria-hidden /> {t('speak.chars.talk', { name: c.name.split(' ')[0] })}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
      <p className="sk-meta">{t('speak.chars.voice.note')}</p>
      {artMissing && <p className="sk-meta" role="note">{t('speak.chars.placeholder')}</p>}
    </section>
  )
}

/** The character picked in the Character Collection, carried through the language and setup steps so the learner is never asked again. */
export function ChosenCharacter({ character, onChange, compact = false }: { character: SpeakingCharacter; onChange: () => void; compact?: boolean }): ReactNode {
  const { t } = useI18n()
  if (compact) { // the small form that lives inside the setup dock
    return (
      <section className="sk-chosen-mini" aria-label={t('speak.char.chosen', { name: character.name })}>
        <div className="sk-chosen-art"><CharacterPortrait avatar={character.avatar} size={52} bare /></div>
        <div className="sk-chosen-text">
          <h2>{character.name}</h2>
          <p className="sk-meta">{character.title}</p>
        </div>
        <button type="button" className="sk-link-btn" onClick={onChange}>{t('speak.char.change')}</button>
      </section>
    )
  }
  return (
    <section className="sk-chosen sk-glass" aria-label={t('speak.char.chosen', { name: character.name })}>
      <div className="sk-chosen-art"><CharacterPortrait avatar={character.avatar} size={74} bare /></div>
      <div className="sk-chosen-text">
        <p className="sk-kicker">{t('speak.char.chosen.label')}</p>
        <h2>{character.name}</h2>
        <p className="sk-meta">{character.title} &middot; {t('speak.chars.levels.short', { from: character.min_level, to: character.max_level })}</p>
      </div>
      <button type="button" className="sk-btn-sm sk-btn-ghost" onClick={onChange}>{t('speak.char.change')}</button>
    </section>
  )
}

/** Choosing a character for a free conversation: four whole portraits to pick from, the chosen one lit and ticked (shown on the setup step). */
export function CharacterPicker({ characters, value, onChange }: { characters: SpeakingCharacter[]; value: string; onChange: (id: string) => void }): ReactNode {
  const { t } = useI18n()
  return (
    <fieldset className="ad-picker">
      <legend>{t('speak.char.title')}</legend>
      <div className="sk-picks">
        {characters.map((c) => {
          const on = value === c.id
          return (
            <label key={c.id} className={`sk-pick ${on ? 'is-on' : ''}`}>
              <input type="radio" name="character" value={c.id} checked={on} onChange={() => onChange(c.id)} />
              <span className="sk-pick-art">
                <CharacterPortrait avatar={c.avatar} size={150} bare />
                {on && <span className="sk-pick-check" aria-hidden><Check size={15} strokeWidth={3.5} /></span>}
              </span>
              <span className="ad-pick-name">{c.name}</span>
              <span className="ad-pick-title">{c.title}</span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
