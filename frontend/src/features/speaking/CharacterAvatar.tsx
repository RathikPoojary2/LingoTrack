import { useId } from 'react'

/**
 * Portraits of the four speaking characters (Sherlock Holmes, Hermione Granger, Jack Sparrow, Tony Stark).
 *
 * TEMPORARY PLACEHOLDER ART. These are hand-built SVG busts in one shared "soft 3D" style (same camera, proportions, key light, rim light and
 * shading), made so the screens work today. They are NOT 3D renders and not official artwork: no image generator was available, and the
 * characters are other people's property (see backend speaking_characters.py), so the final character artwork still has to be supplied by
 * someone with the rights to it. Replacing a portrait later means swapping the matching branch below, or rendering an <img> instead.
 *
 * The portrait reacts only to REAL session state, which the caller passes in from the live connection:
 *   idle          calm, blinking
 *   listening     the microphone is hearing the learner: a soft ring and a leaning head
 *   thinking      the learner has spoken and the reply has not started: three dots
 *   speaking      tutor audio is actually playing: the mouth moves
 *   disconnected  there is no connection: greyed out
 * Nothing animates the mouth unless `state === 'speaking'`.
 */
export type AvatarState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'disconnected'

interface Look {
  skin: [string, string, string] // light, mid, shade
  coat: [string, string]
  trim: string
}

const LOOKS: Record<string, Look> = {
  sherlock: { skin: ['#fbe0c6', '#efc29c', '#c98f6c'], coat: ['#6c6f86', '#363a52'], trim: '#c9a86a' },
  hermione: { skin: ['#f6d2b2', '#e7b38c', '#bd8062'], coat: ['#3d3f63', '#1d1f3a'], trim: '#e0b24a' },
  jack: { skin: ['#e9bd96', '#d09a72', '#a06a49'], coat: ['#b5413c', '#6e1f24'], trim: '#e3b84f' },
  tony: { skin: ['#f3cfae', '#e1ab85', '#b87a5b'], coat: ['#3b4666', '#171c33'], trim: '#e0a63c' },
}

function Hair({ avatar, g }: { avatar: string; g: (n: string) => string }) {
  switch (avatar) {
    case 'sherlock': // dark hair showing under the hat, then a deerstalker with ear flaps
      return (
        <>
          <path d="M58 96 Q56 70 100 66 Q144 70 142 96 Q132 78 100 76 Q68 78 58 96Z" fill="#33251d" />
          <path d="M52 86 Q100 14 148 86 Q100 66 52 86Z" fill={`url(#${g('hat')})`} />
          <path d="M60 80 Q100 36 140 80" fill="none" stroke="#6a5237" strokeWidth="2" opacity="0.55" />
          <path d="M74 66 Q100 40 126 66 M84 76 Q100 54 116 76" fill="none" stroke="#6a5237" strokeWidth="1.6" opacity="0.4" />
          <path d="M60 84 Q100 98 140 84 Q100 88 60 84Z" fill="#8a6c47" />
          <ellipse cx="62" cy="104" rx="10" ry="16" fill={`url(#${g('hat')})`} />
          <ellipse cx="138" cy="104" rx="10" ry="16" fill={`url(#${g('hat')})`} />
          <circle cx="100" cy="31" r="6" fill="#7e6544" />
        </>
      )
    case 'hermione': // big, bushy, wavy hair
      return (
        <>
          {[[56, 96, 22], [60, 76, 24], [74, 58, 24], [100, 50, 26], [126, 58, 24], [140, 76, 24], [144, 96, 22], [52, 116, 18], [148, 116, 18], [66, 126, 14], [134, 126, 14]].map(([x, y, r], i) => (
            <circle key={i} cx={x} cy={y} r={r} fill={`url(#${g('hair')})`} />
          ))}
          <path d="M60 92 Q62 66 100 64 Q138 66 140 92 Q122 76 100 78 Q78 76 60 92Z" fill="#7a4e33" />
        </>
      )
    case 'jack': // a red bandana, a tricorn hat and dark dreadlocks with beads
      return (
        <>
          <path d="M50 100 Q44 140 56 168 Q64 140 62 108Z M150 100 Q156 140 144 168 Q136 140 138 108Z" fill="#2a1d18" />
          <circle cx="52" cy="150" r="3.2" fill={`url(#${g('trim')})`} />
          <circle cx="148" cy="148" r="3.2" fill={`url(#${g('trim')})`} />
          <path d="M58 90 Q60 70 100 68 Q140 70 142 90 Q120 74 100 76 Q80 74 58 90Z" fill="#c33d3a" />
          <path d="M40 78 Q100 38 160 78 Q150 64 130 56 Q100 44 70 56 Q50 64 40 78Z" fill="#211a1c" />
          <path d="M44 78 Q100 90 156 78 Q100 82 44 78Z" fill={`url(#${g('trim')})`} />
          <path d="M70 54 Q100 36 130 54 Q100 46 70 54Z" fill="#3a2f30" />
        </>
      )
    default: // tony: short swept dark hair
      return (
        <>
          <path d="M58 92 Q58 58 100 54 Q142 58 142 92 Q128 72 104 70 Q84 70 72 78 Q64 84 58 92Z" fill={`url(#${g('hair')})`} />
          <path d="M72 66 Q100 54 128 66" fill="none" stroke="#5a463a" strokeWidth="2" opacity="0.5" />
        </>
      )
  }
}

function Face({ avatar }: { avatar: string }) {
  return (
    <>
      <ellipse cx="84" cy="98" rx="8" ry="6.5" fill="#fff" />
      <ellipse cx="116" cy="98" rx="8" ry="6.5" fill="#fff" />
      <g className="ca-eyes">
        <ellipse className="ca-eye" cx="85" cy="98.5" rx="4.6" ry="5.4" fill={avatar === 'jack' ? '#3a2a1f' : '#2b2a45'} />
        <ellipse className="ca-eye" cx="115" cy="98.5" rx="4.6" ry="5.4" fill={avatar === 'jack' ? '#3a2a1f' : '#2b2a45'} />
        <circle cx="86.6" cy="96.2" r="1.7" fill="#fff" />
        <circle cx="116.6" cy="96.2" r="1.7" fill="#fff" />
      </g>
      {avatar === 'jack' && <path d="M75 96 Q84 90 93 96 M107 96 Q116 90 125 96" fill="none" stroke="#2a1d18" strokeWidth="3.2" strokeLinecap="round" opacity="0.7" />}
      <path d={avatar === 'sherlock' ? 'M74 86 Q84 80 94 86 M106 86 Q116 80 126 86' : avatar === 'tony' ? 'M74 87 Q84 82 94 86 M106 86 Q116 82 126 87' : 'M75 88 Q84 83 93 88 M107 88 Q116 83 125 88'} fill="none" stroke="#3a2a22" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M100 100 q-4 12 -1 15 q4 2 7 -1" fill="none" stroke="#a86f50" strokeWidth="2" strokeLinecap="round" opacity="0.55" />
      <ellipse className="ca-mouth" cx="100" cy="124" rx="9" ry="3.4" fill="#7a2f3a" />
      <circle cx="72" cy="112" r="6" fill="#ff8e9c" opacity="0.28" />
      <circle cx="128" cy="112" r="6" fill="#ff8e9c" opacity="0.28" />
      {avatar === 'jack' && <path d="M82 118 Q100 112 118 118 Q112 122 100 120 Q88 122 82 118Z" fill="#2a1d18" />}
      {avatar === 'jack' && <path d="M96 132 Q94 150 98 158 M104 132 Q106 150 102 158" fill="none" stroke="#2a1d18" strokeWidth="3" strokeLinecap="round" />}
      {avatar === 'tony' && <path d="M84 120 Q100 112 116 120 Q112 124 100 122 Q88 124 84 120Z M92 128 Q100 138 108 128 Q100 132 92 128Z" fill="#2b2118" opacity="0.9" />}
    </>
  )
}

function Outfit({ avatar, look, g }: { avatar: string; look: Look; g: (n: string) => string }) {
  switch (avatar) {
    case 'sherlock': // an Inverness cape with a high collar, a pipe and a glowing ember
      return (
        <>
          <path d="M28 222 Q30 152 100 148 Q170 152 172 222Z" fill={`url(#${g('coat')})`} />
          <path d="M44 168 Q100 190 156 168 L160 190 Q100 214 40 190Z" fill="#4b4e68" />
          <path d="M70 148 L100 176 L130 148 L128 140 L100 154 L72 140Z" fill="#e9e2d2" />
          <path d="M100 176 L92 222 M100 176 L108 222" stroke="#2c2f46" strokeWidth="2" />
          <path d="M112 128 Q130 130 138 142" fill="none" stroke="#5a3a26" strokeWidth="4" strokeLinecap="round" />
          <circle cx="140" cy="146" r="8" fill="#6b4630" />
          <circle cx="140" cy="141" r="3.6" fill="#ff9a3c" opacity="0.9" />
        </>
      )
    case 'hermione': // a dark robe, a striped scarf and a wand with a spark
      return (
        <>
          <path d="M28 222 Q30 152 100 148 Q170 152 172 222Z" fill={`url(#${g('coat')})`} />
          <path d="M62 146 Q100 172 138 146 L142 164 Q100 190 58 164Z" fill="#a8323d" />
          <path d="M66 156 Q100 178 134 156 M62 164 Q100 186 138 164" fill="none" stroke={look.trim} strokeWidth="3.4" opacity="0.9" />
          <path d="M138 164 L142 200 L152 200 L148 164Z" fill="#a8323d" />
          <path d="M148 196 L146 202 M144 196 L142 202" stroke={look.trim} strokeWidth="2" />
          <path d="M158 176 L184 130" stroke="#7b5636" strokeWidth="4" strokeLinecap="round" />
          <circle cx="185" cy="128" r="5" fill="#8ff0e4" opacity="0.95" />
          <circle cx="185" cy="128" r="10" fill="#8ff0e4" opacity="0.3" />
        </>
      )
    case 'jack': // a burgundy coat with gold trim and a compass
      return (
        <>
          <path d="M28 222 Q30 152 100 148 Q170 152 172 222Z" fill={`url(#${g('coat')})`} />
          <path d="M74 148 L100 190 L126 148 L120 144 L100 170 L80 144Z" fill="#efe3c6" />
          <path d="M44 170 Q70 160 82 150 M156 170 Q130 160 118 150" fill="none" stroke={`url(#${g('trim')})`} strokeWidth="4" />
          <circle cx="100" cy="194" r="9" fill={`url(#${g('trim')})`} />
          <circle cx="100" cy="194" r="5.4" fill="#2a3552" />
          <path d="M100 189 L102 194 L100 199 L98 194Z" fill="#f4e7b8" />
        </>
      )
    default: // tony: a dark jacket with red-and-gold trim and a glowing core on the chest
      return (
        <>
          <path d="M28 222 Q30 152 100 148 Q170 152 172 222Z" fill={`url(#${g('coat')})`} />
          <path d="M70 148 L100 168 L130 148 L124 144 L100 158 L76 144Z" fill="#cfd6e6" />
          <path d="M40 176 Q70 166 84 154 M160 176 Q130 166 116 154" fill="none" stroke="#b5322c" strokeWidth="5" />
          <path d="M44 188 Q72 178 86 168 M156 188 Q128 178 114 168" fill="none" stroke={`url(#${g('trim')})`} strokeWidth="2.4" />
          <circle cx="100" cy="192" r="15" fill="#10203a" />
          <circle cx="100" cy="192" r="11" fill="none" stroke="#8ff0e4" strokeWidth="2.2" opacity="0.9" />
          <circle cx="100" cy="192" r="6" fill="#d9fff9" />
          <circle cx="100" cy="192" r="22" fill="#42d6c2" opacity="0.22" />
        </>
      )
  }
}

export function CharacterAvatar({
  avatar, state = 'idle', size = 180, label,
}: {
  avatar: string
  state?: AvatarState
  size?: number
  /** Accessible name; omitted when the character's name is printed right beside the portrait. */
  label?: string
}) {
  const key = LOOKS[avatar] ? avatar : 'hermione'
  const look = LOOKS[key]
  const id = useId().replace(/:/g, '')
  const g = (n: string) => `${id}${n}`
  return (
    <svg
      className={`ca ca-${state} ca-${key}`}
      width={size}
      height={size * 1.1}
      viewBox="0 0 200 220"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      data-state={state}
      data-placeholder="true"
    >
      <defs>
        <radialGradient id={g('skin')} cx="38%" cy="30%" r="75%">
          <stop offset="0" stopColor={look.skin[0]} />
          <stop offset="0.55" stopColor={look.skin[1]} />
          <stop offset="1" stopColor={look.skin[2]} />
        </radialGradient>
        <linearGradient id={g('coat')} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor={look.coat[0]} />
          <stop offset="1" stopColor={look.coat[1]} />
        </linearGradient>
        <linearGradient id={g('trim')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff2c2" />
          <stop offset="0.5" stopColor={look.trim} />
          <stop offset="1" stopColor="#a67a28" />
        </linearGradient>
        <linearGradient id={g('hat')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#d9bf8e" />
          <stop offset="1" stopColor="#7e6544" />
        </linearGradient>
        <radialGradient id={g('hair')} cx="35%" cy="28%" r="80%">
          <stop offset="0" stopColor={key === 'hermione' ? '#a8714b' : '#5b4638'} />
          <stop offset="1" stopColor={key === 'hermione' ? '#4d2f1d' : '#1f1712'} />
        </radialGradient>
        <radialGradient id={g('glow')} cx="50%" cy="42%" r="60%">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#8fd7f2" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={g('shade')} cx="34%" cy="26%" r="80%">
          <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#10203a" stopOpacity="0.28" />
        </radialGradient>
      </defs>
      <ellipse cx="100" cy="212" rx="62" ry="8" fill="#10203a" opacity="0.28" />
      <circle className="ca-ring" cx="100" cy="108" r="98" fill={`url(#${g('glow')})`} />
      <g className="ca-body">
        <Outfit avatar={key} look={look} g={g} />
        <rect x="86" y="124" width="28" height="30" rx="9" fill={`url(#${g('skin')})`} />
        <path d="M86 138 Q100 150 114 138 L114 150 Q100 158 86 150Z" fill="#10203a" opacity="0.16" />
        <g className="ca-head">
          <circle cx="60" cy="106" r="11" fill={`url(#${g('skin')})`} />
          <circle cx="140" cy="106" r="11" fill={`url(#${g('skin')})`} />
          <ellipse cx="100" cy="98" rx="41" ry="46" fill={`url(#${g('skin')})`} />
          <ellipse cx="100" cy="98" rx="41" ry="46" fill={`url(#${g('shade')})`} />
          <Hair avatar={key} g={g} />
          <Face avatar={key} />
          <ellipse cx="82" cy="70" rx="14" ry="5" fill="#fff" opacity="0.18" transform="rotate(-18 82 70)" />
          <path d="M60 92 Q58 118 76 136" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" opacity="0.28" />
        </g>
        <path d="M30 222 Q32 156 62 150" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" opacity="0.22" />
      </g>
      <g className="ca-dots" aria-hidden>
        <circle cx="86" cy="18" r="5" />
        <circle cx="100" cy="18" r="5" />
        <circle cx="114" cy="18" r="5" />
      </g>
    </svg>
  )
}
