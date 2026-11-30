import { useId } from 'react'

export type MascotMood =
  | 'idle'
  | 'greeting'
  | 'teaching'
  | 'speaking'
  | 'listening'
  | 'thinking'
  | 'correct'
  | 'incorrect'
  | 'celebrate'
  | 'achievement'
  | 'unlock'
  | 'loading'
  | 'sleep'
  // older names still accepted
  | 'happy'
  | 'cheer'
  | 'think'
  | 'oops'

type Mood = Exclude<MascotMood, 'happy' | 'cheer' | 'think' | 'oops'>

const ALIAS: Record<string, Mood> = {
  happy: 'idle',
  cheer: 'celebrate',
  think: 'thinking',
  oops: 'incorrect',
}

interface Props {
  mood?: MascotMood
  size?: number
  /** Gentle idle float. Respects prefers-reduced-motion through the global CSS rule. */
  float?: boolean
  label?: string
  className?: string
}

const INK = '#29264f'

function Spark({ x, y, s = 1, c = '#8fd0e0' }: { x: number; y: number; s?: number; c?: string }) {
  return <path transform={`translate(${x} ${y}) scale(${s})`} d="M0 -9 L2.8 -2.8 L9 0 L2.8 2.8 L0 9 L-2.8 2.8 L-9 0 L-2.8 -2.8Z" fill={c} stroke={INK} strokeWidth="1.6" strokeLinejoin="round" />
}

/**
 * Lumo, the LingoTrack companion: a small round spell-bubble creature with a mint sprout, a coral scarf-cape, a glowing
 * rune on its brow and a tiny star wand. Original artwork, pure SVG (no image weight). One character in ten states:
 * idle, greeting (waves), teaching (presents a glowing page), speaking (mouth moves), listening (sound rings), thinking,
 * correct (stars), incorrect (supportive), celebrate (lesson complete), achievement (trophy burst) and loading (a small
 * magic orbit instead of a spinner). Decorative unless a label is passed.
 */
export function Mascot({ mood: raw = 'idle', size = 160, float = false, label, className = '' }: Props) {
  const mood = ALIAS[raw] ?? (raw as Mood)
  const gid = useId().replace(/:/g, '')
  const eyesClosed = mood === 'sleep' || mood === 'loading'
  const up = mood === 'thinking'
  const armsUp = mood === 'celebrate' || mood === 'correct' || mood === 'achievement' || mood === 'unlock'
  const smile = mood === 'idle' || mood === 'listening' || mood === 'greeting' || mood === 'teaching'
  const wow = mood === 'correct' || mood === 'celebrate' || mood === 'achievement' || mood === 'unlock'
  return (
    <svg
      className={`mascot mascot-${mood} ${float ? 'mascot-float' : ''} ${className}`}
      width={size}
      height={size}
      viewBox="0 0 200 200"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <defs>
        <radialGradient id={`${gid}b`} cx="36%" cy="26%" r="88%">
          <stop offset="0" stopColor="#d9d2fb" />
          <stop offset="0.5" stopColor="#9a8be9" />
          <stop offset="1" stopColor="#6450c8" />
        </radialGradient>
        <linearGradient id={`${gid}c`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffa996" />
          <stop offset="1" stopColor="#f2684f" />
        </linearGradient>
        <radialGradient id={`${gid}h`}>
          <stop offset="0" stopColor="#e3f3f8" stopOpacity="0.95" />
          <stop offset="1" stopColor="#e3f3f8" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="100" cy="192" rx="56" ry="6" fill={INK} opacity="0.2" />

      {/* soft magic halo for the celebratory states */}
      {(mood === 'achievement' || mood === 'celebrate') && <circle className="mascot-sparkles" cx="100" cy="100" r="98" fill={`url(#${gid}h)`} />}

      {/* listening rings */}
      {mood === 'listening' && (
        <g fill="none" stroke="#73d6a1" strokeWidth="5" className="mascot-rings">
          <circle cx="100" cy="104" r="84" opacity="0.7" />
          <circle cx="100" cy="104" r="96" opacity="0.4" />
        </g>
      )}

      {/* loading: a little orbit of lights */}
      {mood === 'loading' && (
        <g className="mascot-orbit" style={{ transformOrigin: '100px 104px' }}>
          <Spark x={100} y={2} s={1.1} />
          <Spark x={196} y={104} s={0.8} c="#ff927e" />
          <Spark x={4} y={110} s={0.8} c="#73d6a1" />
        </g>
      )}

      {/* scarf-cape */}
      <path d="M40 120 C14 140 14 176 30 190 L78 168 Z" fill={`url(#${gid}c)`} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M160 120 C186 140 186 176 170 190 L122 168 Z" fill={`url(#${gid}c)`} stroke={INK} strokeWidth="4" strokeLinejoin="round" />

      {/* sprout */}
      <path d="M100 30 C100 18 98 12 92 6" stroke="#2f9e6b" strokeWidth="5" strokeLinecap="round" fill="none" />
      <path d="M92 8 C74 0 64 10 66 22 C80 24 90 20 92 8Z" fill="#73d6a1" stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M96 12 C108 0 124 4 126 16 C114 22 102 20 96 12Z" fill="#a8ecc7" stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />

      {/* arms */}
      {armsUp ? (
        <>
          <ellipse cx="20" cy="82" rx="13" ry="19" transform="rotate(28 20 82)" fill="#9a8be9" stroke={INK} strokeWidth="4" />
          <ellipse cx="180" cy="82" rx="13" ry="19" transform="rotate(-28 180 82)" fill="#9a8be9" stroke={INK} strokeWidth="4" />
        </>
      ) : (
        <>
          <ellipse cx="22" cy="124" rx="13" ry="17" transform="rotate(18 22 124)" fill="#9a8be9" stroke={INK} strokeWidth="4" />
          {mood !== 'teaching' && mood !== 'greeting' && <ellipse cx="178" cy="124" rx="13" ry="17" transform="rotate(-18 178 124)" fill="#9a8be9" stroke={INK} strokeWidth="4" />}
        </>
      )}

      {/* body: a rounded spell-bubble with a tail */}
      <path
        d="M100 30 C150 30 176 62 176 106 C176 150 146 178 100 178 C82 178 66 174 52 168 L28 186 L34 154 C26 140 24 124 24 106 C24 62 50 30 100 30Z"
        fill={`url(#${gid}b)`}
        stroke={INK}
        strokeWidth="5"
        strokeLinejoin="round"
      />
      <ellipse cx="100" cy="134" rx="46" ry="30" fill="#f1edff" opacity="0.92" />
      <path d="M56 62 C66 48 80 42 94 42" stroke="#fff" strokeWidth="7" strokeLinecap="round" opacity="0.6" fill="none" />
      {/* glowing rune on the brow + star emblem */}
      <path className="mascot-sparkles" d="M100 50 l3 7 7 1 -5 5 2 7 -7 -4 -7 4 2 -7 -5 -5 7 -1z" fill="#8fd0e0" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <path d="M100 150 l4 9 10 1 -8 6 3 10 -9 -6 -9 6 3 -10 -8 -6 10 -1z" fill="#8fd0e0" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" transform="translate(0 -8)" />

      {/* cheeks */}
      <circle cx="52" cy="118" r="9" fill="#ff927e" opacity="0.65" />
      <circle cx="148" cy="118" r="9" fill="#ff927e" opacity="0.65" />

      {/* eyes */}
      {eyesClosed ? (
        <g stroke={INK} strokeWidth="5" strokeLinecap="round" fill="none">
          <path d="M60 100 Q74 110 88 100" />
          <path d="M112 100 Q126 110 140 100" />
        </g>
      ) : (
        <g className="mascot-eyes">
          <ellipse cx="74" cy="98" rx="15" ry="18" fill="#fff" stroke={INK} strokeWidth="4" />
          <ellipse cx="126" cy="98" rx="15" ry="18" fill="#fff" stroke={INK} strokeWidth="4" />
          <circle cx={up ? 80 : 75} cy={up ? 91 : 101} r="8.5" fill={INK} />
          <circle cx={up ? 132 : 127} cy={up ? 91 : 101} r="8.5" fill={INK} />
          <circle cx={up ? 83 : 78} cy={up ? 88 : 98} r="3" fill="#fff" />
          <circle cx={up ? 135 : 130} cy={up ? 88 : 98} r="3" fill="#fff" />
        </g>
      )}
      {mood === 'incorrect' && <path d="M58 76 Q74 68 88 78 M112 78 Q126 68 142 76" stroke={INK} strokeWidth="4" strokeLinecap="round" fill="none" />}

      {/* mouth */}
      {smile && <path d="M84 136 Q100 150 116 136" stroke={INK} strokeWidth="5" strokeLinecap="round" fill="none" />}
      {wow && (
        <>
          <path d="M80 132 Q100 166 120 132 Z" fill="#a8362a" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
          <path d="M90 145 Q100 153 110 145 Q100 141 90 145Z" fill="#ff927e" />
        </>
      )}
      {mood === 'speaking' && (
        <g className="mascot-mouth">
          <ellipse cx="100" cy="142" rx="14" ry="9" fill="#a8362a" stroke={INK} strokeWidth="4" />
          <ellipse cx="100" cy="146" rx="8" ry="3.5" fill="#ff927e" />
        </g>
      )}
      {mood === 'thinking' && <circle cx="108" cy="142" r="6" fill="#a8362a" stroke={INK} strokeWidth="3" />}
      {mood === 'incorrect' && <path d="M86 148 Q100 134 114 148" stroke={INK} strokeWidth="5" strokeLinecap="round" fill="none" />}
      {(mood === 'sleep' || mood === 'loading') && <path d="M90 140 Q100 146 110 140" stroke={INK} strokeWidth="4" strokeLinecap="round" fill="none" />}

      {/* greeting: a waving arm */}
      {mood === 'greeting' && (
        <g className="mascot-wave" style={{ transformOrigin: '176px 124px' }}>
          <ellipse cx="184" cy="92" rx="13" ry="19" transform="rotate(-24 184 92)" fill="#9a8be9" stroke={INK} strokeWidth="4" />
        </g>
      )}

      {/* teaching: a glowing page held out, wand pointing at it */}
      {mood === 'teaching' && (
        <g>
          <ellipse cx="178" cy="126" rx="13" ry="17" transform="rotate(-30 178 126)" fill="#9a8be9" stroke={INK} strokeWidth="4" />
          <g className="mascot-page" style={{ transformOrigin: '174px 82px' }}>
            <rect x="150" y="48" width="44" height="36" rx="5" fill="#f6f9fd" stroke={INK} strokeWidth="3" />
            <path d="M158 60 H186 M158 69 H178" stroke="#7560d9" strokeWidth="3.5" strokeLinecap="round" />
            <Spark x={192} y={46} s={0.9} />
          </g>
        </g>
      )}

      {/* extras */}
      {mood === 'thinking' && (
        <g fill="#fff" stroke={INK} strokeWidth="2.5">
          <circle cx="164" cy="40" r="4" />
          <circle cx="176" cy="26" r="6" />
          <circle cx="190" cy="10" r="8" />
        </g>
      )}
      {(mood === 'celebrate' || mood === 'correct') && (
        <g className="mascot-sparkles">
          <Spark x={26} y={44} s={1.1} />
          <Spark x={176} y={36} s={1.1} />
          <Spark x={100} y={14} s={0.7} c="#ff927e" />
        </g>
      )}
      {mood === 'achievement' && (
        <g>
          <g className="mascot-sparkles"><Spark x={20} y={50} s={1.2} /><Spark x={182} y={46} s={1.2} /><Spark x={44} y={14} s={0.8} c="#73d6a1" /><Spark x={158} y={12} s={0.8} c="#ff927e" /></g>
          <g stroke={INK} strokeWidth="3" strokeLinejoin="round">
            <path d="M80 8 h40 v18 a20 20 0 0 1 -40 0Z" fill="#8fd0e0" />
            <path d="M80 12 h-10 a10 10 0 0 0 10 16 M120 12 h10 a10 10 0 0 1 -10 16" fill="none" />
            <path d="M100 46 v8 M88 56 h24" />
          </g>
        </g>
      )}
      {mood === 'unlock' && (
        <g>
          <g className="mascot-sparkles"><Spark x={24} y={48} s={1.1} /><Spark x={178} y={44} s={1.1} /><Spark x={100} y={8} s={0.8} c="#73d6a1" /></g>
          <g stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
            <circle cx="100" cy="22" r="11" fill="#8fd0e0" />
            <circle cx="100" cy="22" r="4" fill={INK} stroke="none" />
            <path d="M100 33 V58 M100 46 h10 M100 56 h8" fill="none" />
          </g>
        </g>
      )}
      {mood === 'incorrect' && <path d="M158 62 q8 12 0 20 q-8 -8 0 -20z" fill="#9fd9f7" stroke={INK} strokeWidth="2.5" />}

      {/* tiny star wand, always at Lumo's side (hidden when the arm is busy) */}
      {(mood === 'idle' || mood === 'speaking' || mood === 'listening' || mood === 'thinking' || mood === 'incorrect') && (
        <g>
          <path d="M170 150 L186 122" stroke="#a0724d" strokeWidth="5" strokeLinecap="round" />
          <path d="M170 150 L186 122" stroke={INK} strokeWidth="1.5" strokeLinecap="round" opacity="0.5" />
          <Spark x={188} y={118} s={0.85} />
        </g>
      )}
    </svg>
  )
}
