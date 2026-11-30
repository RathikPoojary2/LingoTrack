import { useId, useState, type ReactElement } from 'react'
import { landmarkSrc } from '../speaking/landmarks'

/**
 * Illustrated destination scenes for the Languages gallery: a layered sky, sun, clouds, hills and one landmark silhouette per language,
 * drawn as local SVG (no external images, nothing to download). When the local landmark vector illustration in
 * `public/speaking/landmarks/<code>.svg` loads, it fades in cleanly over the scene so both galleries share the same 25 bespoke artworks.
 */
type Tone = 'dawn' | 'day' | 'gold' | 'dusk' | 'tropic' | 'snow' | 'red'
type Kind =
  | 'clock' | 'gate' | 'spires' | 'tower' | 'colosseum' | 'pagoda' | 'belem' | 'onion' | 'arabianDesert' | 'palace' | 'greatwall'
  | 'indiaGate' | 'brihadeeswarar' | 'konark' | 'charminar' | 'houseboat' | 'bridge' | 'statueOfUnity' | 'goldenDome' | 'kaziranga'
  | 'gurukul' | 'goaCoast' | 'mysorePalace' | 'gatewayMumbai' | 'mughal' | 'scenic'

// sky top, sky bottom, sun, far hills, near hills, landmark
const TONES: Record<Tone, [string, string, string, string, string, string]> = {
  dawn: ['#ffd9a8', '#ff9fb2', '#fff3c4', '#b46a8a', '#7b4a7f', '#3b2a55'],
  day: ['#5bb8f0', '#cdeeff', '#fff6c2', '#78c6a3', '#3f9a8a', '#1f4a6e'],
  gold: ['#ffcf70', '#ff8e5e', '#fff0b0', '#c26a4a', '#8a3f45', '#3a1f33'],
  dusk: ['#5a4aa8', '#e98bb5', '#ffe3a3', '#4a3b86', '#2d2760', '#1a1640'],
  tropic: ['#46c8e8', '#bff5df', '#fff7c0', '#2ea86f', '#1e7d5a', '#123f3a'],
  snow: ['#8ec5ff', '#e6f2ff', '#fffbe0', '#cfe3f7', '#9bbbe0', '#35527a'],
  red: ['#ff9a8a', '#ffd9c0', '#fff2c8', '#c94d4d', '#8c2f3a', '#3a1620'],
}

const ART: Record<string, { tone: Tone; kind: Kind }> = {
  en: { tone: 'day', kind: 'clock' }, de: { tone: 'day', kind: 'gate' }, es: { tone: 'gold', kind: 'spires' }, fr: { tone: 'dusk', kind: 'tower' },
  it: { tone: 'gold', kind: 'colosseum' }, ja: { tone: 'dawn', kind: 'pagoda' }, pt: { tone: 'day', kind: 'belem' }, ru: { tone: 'snow', kind: 'onion' },
  ar: { tone: 'dusk', kind: 'arabianDesert' }, ur: { tone: 'dusk', kind: 'mughal' }, ko: { tone: 'dawn', kind: 'palace' }, zh: { tone: 'red', kind: 'greatwall' },
  hi: { tone: 'gold', kind: 'indiaGate' }, mr: { tone: 'tropic', kind: 'gatewayMumbai' }, ta: { tone: 'gold', kind: 'brihadeeswarar' }, kn: { tone: 'dusk', kind: 'mysorePalace' },
  te: { tone: 'day', kind: 'charminar' }, ml: { tone: 'tropic', kind: 'houseboat' }, bn: { tone: 'dawn', kind: 'bridge' }, gu: { tone: 'gold', kind: 'statueOfUnity' },
  pa: { tone: 'day', kind: 'goldenDome' }, or: { tone: 'gold', kind: 'konark' }, as: { tone: 'tropic', kind: 'kaziranga' }, sa: { tone: 'gold', kind: 'gurukul' },
  kok: { tone: 'tropic', kind: 'goaCoast' },
}
const FALLBACK = { tone: 'day' as Tone, kind: 'scenic' as Kind }

const range = (n: number) => Array.from({ length: n }, (_, i) => i)
const STROKE = { stroke: 'var(--lm)', fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }

// Every landmark sits on the ground line y = 150 inside a 320 x 200 scene and is filled with --lm (the tone's dark colour).
const LANDMARK: Record<Kind, () => ReactElement> = {
  clock: () => (<g><rect x="138" y="60" width="44" height="90" /><path d="M134 60l26-34 26 34z" /><circle cx="160" cy="86" r="11" fill="#fff6d8" /><path d="M160 80v6l5 3" stroke="#243c5a" strokeWidth="2" fill="none" /><rect x="182" y="112" width="70" height="38" /><rect x="68" y="120" width="70" height="30" /></g>),
  gate: () => (<g><rect x="80" y="86" width="160" height="10" /><rect x="86" y="74" width="148" height="12" /><path d="M150 74l10-22 10 22z" />{range(6).map((i) => <rect key={i} x={92 + i * 25} y="96" width="12" height="54" />)}<rect x="76" y="148" width="168" height="6" /></g>),
  spires: () => (<g>{[[100, 78], [130, 48], [160, 26], [190, 48], [220, 78]].map(([x, y]) => <path key={x} d={`M${x - 11} 150V${y + 16}L${x} ${y}L${x + 11} ${y + 16}V150z`} />)}<rect x="92" y="130" width="136" height="20" /></g>),
  tower: () => (<g><path d="M160 32l-22 118h12l10-62 10 62h12z" /><rect x="144" y="92" width="32" height="5" /><rect x="136" y="124" width="48" height="6" /><path d="M146 150q14-26 28 0z" fill="rgba(255,255,255,.25)" /></g>),
  colosseum: () => (<g><path d="M66 150V102q94-24 188 0v48z" />{range(7).map((i) => <path key={i} d={`M${82 + i * 25} 150v-14a7 7 0 0 1 14 0v14z`} fill="rgba(255,255,255,.28)" />)}{range(7).map((i) => <path key={`b${i}`} d={`M${82 + i * 25} 126v-12a7 7 0 0 1 14 0v12z`} fill="rgba(255,255,255,.2)" />)}</g>),
  pagoda: () => (<g><path d="M205 150L250 78l56 72z" fill="#e4f0ff" opacity=".7" />{range(4).map((i) => <g key={i}><path d={`M${108 + i * 8} ${140 - i * 24}h${104 - i * 16}l8-8H${100 + i * 8}z`} /><rect x={122 + i * 8} y={118 - i * 24} width={76 - i * 16} height="14" /></g>)}<rect x="158" y="34" width="4" height="16" /></g>),
  greatwall: () => (<g><path d="M10 150L90 116l70 14 62-32 98 28v24z" />{[[84, 98], [146, 108], [212, 80]].map(([x, y]) => <rect key={x} x={x} y={y} width="20" height="26" />)}<path d="M80 98h40l-4-8H84z" /></g>),
  indiaGate: () => (<g><rect x="102" y="76" width="116" height="10" /><path d="M110 150V86h100v64h-20V104a30 30 0 0 0-60 0v46z" /><rect x="152" y="62" width="16" height="14" /></g>),
  gatewayMumbai: () => (<g><rect x="94" y="102" width="132" height="48" /><path d="M138 150v-28a22 22 0 0 1 44 0v28z" fill="rgba(255,255,255,.28)" /><path d="M138 102q22-28 44 0z" /><rect x="90" y="84" width="12" height="66" /><rect x="218" y="84" width="12" height="66" /><rect x="0" y="150" width="320" height="50" fill="#3aa6c8" opacity=".4" /></g>),
  brihadeeswarar: () => (<g><path d="M92 150l8-26h120l8 26z" /><path d="M106 124l8-24h92l8 24z" /><path d="M120 100l7-22h66l7 22z" /><path d="M134 78l6-20h40l6 20z" /><path d="M147 58l5-16h16l5 16z" /><rect x="156" y="28" width="8" height="14" />{range(5).map((i) => <rect key={i} x={118 + i * 20} y="132" width="8" height="18" fill="rgba(255,255,255,.22)" />)}</g>),
  mysorePalace: () => (<g><rect x="74" y="114" width="172" height="36" /><rect x="136" y="90" width="48" height="60" /><path d="M140 90q20-34 40 0z" fill="#f4c553" /><rect x="158" y="54" width="4" height="14" fill="#f4c553" />{[86, 222].map((x) => <path key={x} d={`M${x} 114q8-18 16 0z`} fill="#c94b56" />)}{range(5).map((i) => <rect key={i} x={92 + i * 32} y="126" width="10" height="24" rx="5" fill="#ffd269" />)}</g>),
  konark: () => (<g><rect x="92" y="122" width="136" height="28" /><path d="M102 122l58-48 58 48z" /><ellipse cx="160" cy="70" rx="16" ry="7" /><circle cx="136" cy="138" r="16" fill="#e09d55" stroke="var(--lm)" strokeWidth="3" /><circle cx="184" cy="138" r="16" fill="#e09d55" stroke="var(--lm)" strokeWidth="3" /></g>),
  charminar: () => (<g><rect x="104" y="86" width="112" height="64" /><path d="M142 150v-28a18 18 0 0 1 36 0v28z" fill="rgba(255,255,255,.25)" /><ellipse cx="160" cy="86" rx="22" ry="11" />{[92, 212].map((x) => <g key={x}><rect x={x} y="52" width="16" height="98" /><ellipse cx={x + 8} cy="50" rx="11" ry="10" /><rect x={x + 6} y="34" width="4" height="10" /></g>)}</g>),
  houseboat: () => (<g><rect x="0" y="150" width="320" height="50" fill="#3aa6c8" opacity=".5" /><path d="M96 150h128l-14 14H110z" /><path d="M112 150l10-26h76l10 26z" /><path d="M122 124q38-20 76 0z" fill="#e0b25a" /><g {...STROKE} strokeWidth="5"><path d="M56 150q4-50 16-72" /><path d="M72 78q-24-2-36 14M72 78q22-8 40 6M72 78q-8-22-26-22M72 78q10-20 30-18" strokeWidth="4" /><path d="M262 150q-4-44-16-64" /><path d="M246 86q22-2 34 12M246 86q-20-8-36 6" strokeWidth="4" /></g></g>),
  bridge: () => (<g><rect x="30" y="138" width="260" height="7" /><g {...STROKE} strokeWidth="6"><path d="M92 138L160 58l68 80" /><path d="M116 138l44-62 44 62M138 138l22-36 22 36" strokeWidth="3" /></g><rect x="86" y="138" width="12" height="12" /><rect x="222" y="138" width="12" height="12" /></g>),
  statueOfUnity: () => (<g><rect x="142" y="128" width="36" height="22" /><polygon points="146,128 174,128 178,72 142,72" /><rect x="136" y="72" width="7" height="36" rx="3" /><rect x="177" y="72" width="7" height="36" rx="3" /><circle cx="160" cy="58" r="9" /><rect x="0" y="150" width="320" height="50" fill="#4ea8c9" opacity=".45" /></g>),
  goldenDome: () => (<g><rect x="96" y="124" width="128" height="26" /><rect x="118" y="100" width="84" height="24" /><ellipse cx="160" cy="98" rx="38" ry="30" fill="#f4c553" /><rect x="158" y="56" width="4" height="14" fill="#f4c553" />{[110, 210].map((x) => <ellipse key={x} cx={x} cy="106" rx="11" ry="9" fill="#f4c553" />)}<rect x="0" y="150" width="320" height="50" fill="#5fb6d9" opacity=".45" /></g>),
  kaziranga: () => (<g><ellipse cx="144" cy="134" rx="26" ry="15" /><ellipse cx="122" cy="130" rx="12" ry="9" /><polygon points="111,125 106,115 117,123" fill="#fff" /><rect x="122" y="142" width="7" height="10" /><rect x="152" y="142" width="7" height="10" /><rect x="210" y="128" width="52" height="22" /><polygon points="204,128 236,104 268,128" /></g>),
  gurukul: () => (<g><rect x="118" y="124" width="84" height="26" /><path d="M104 124q56-36 112 0z" fill="#d9943b" /><path d="M132 106q28-22 56 0z" fill="#e6a84c" /><rect x="64" y="114" width="10" height="36" /><circle cx="69" cy="104" r="22" fill="#2b753f" /></g>),
  goaCoast: () => (<g><rect x="86" y="106" width="80" height="44" fill="#fbf7ee" /><path d="M94 106q32-28 64 0z" fill="#fbf7ee" /><rect x="84" y="90" width="16" height="60" fill="#fbf7ee" /><rect x="152" y="90" width="16" height="60" fill="#fbf7ee" /><path d="M82 90l10-14 10 14zM150 90l10-14 10 14z" fill="#c4553b" /><g {...STROKE} strokeWidth="4"><path d="M236 150q-2-36-12-54M224 96q-18-4-28 10M224 96q18-6 28 8" /></g><rect x="0" y="150" width="320" height="50" fill="#2fa8cf" opacity=".45" /></g>),
  onion: () => (<g>{([[160, 74, 22, '#e0473d'], [116, 98, 16, '#3aa0d6'], [204, 98, 16, '#f2c14e'], [138, 118, 14, '#58b368'], [182, 118, 14, '#9b6ad6']] as const).map(([x, y, r, c]) => <g key={x}><rect x={x - r * 0.7} y={y + r * 0.4} width={r * 1.4} height={150 - y - r * 0.4} /><path d={`M${x - r} ${y + r * 0.4}Q${x - r} ${y - r * 0.6} ${x} ${y - r * 1.7}Q${x + r} ${y - r * 0.6} ${x + r} ${y + r * 0.4}z`} fill={c} /></g>)}</g>),
  mughal: () => (<g><rect x="116" y="106" width="88" height="44" fill="#fbf7ee" /><path d="M138 106q22-40 44 0z" fill="#fbf7ee" /><path d="M148 150v-24a12 12 0 0 1 24 0v24z" fill="rgba(36,60,90,.4)" />{[86, 224].map((x) => <g key={x}><rect x={x} y="76" width="10" height="74" fill="#fbf7ee" /><path d={`M${x - 2} 76q7-12 14 0z`} fill="#fbf7ee" /></g>)}</g>),
  arabianDesert: () => (<g>{[84, 220].map((x) => <g key={x}><rect x={x} y="66" width="16" height="84" /><path d={`M${x - 3} 66q11-20 22 0z`} /><circle cx={x + 8} cy="50" r="5" fill="#fff0b0" /></g>)}<rect x="124" y="110" width="72" height="40" /><path d="M120 110q40-58 80 0z" /><circle cx="160" cy="48" r="6" fill="#fff0b0" /></g>),
  palace: () => (<g><path d="M30 150L110 70l50 50 50-60 80 90z" fill="rgba(36,60,90,.28)" /><rect x="96" y="114" width="128" height="36" />{range(5).map((i) => <rect key={i} x={106 + i * 24} y="118" width="7" height="32" fill="rgba(255,255,255,.22)" />)}<path d="M68 114q92-28 184 0l-12 12H80z" /><path d="M112 90q48-22 96 0l-10 12h-76z" /><rect x="148" y="72" width="24" height="16" /></g>),
  belem: () => (<g><rect x="96" y="128" width="128" height="22" /><rect x="130" y="74" width="60" height="76" />{[126, 182].map((x) => <g key={x}><rect x={x} y="60" width="12" height="18" /><path d={`M${x - 2} 60l8-12 8 12z`} /></g>)}<rect x="0" y="150" width="320" height="50" fill="#389ec9" opacity=".45" /></g>),
  scenic: () => (<g><path d="M40 150L115 88l55 44 45-34 65 52z" opacity=".55" /></g>),
}

/** The photo, if one really exists and decodes; otherwise nothing (the SVG scene underneath is the card's artwork). */
function Photo({ code }: { code: string }) {
  const [ok, setOk] = useState(false)
  const src = landmarkSrc(code)
  if (!src) return null
  return <img className="lg-photo" src={src} alt="" loading="lazy" decoding="async" draggable={false} data-ready={ok} onLoad={(e) => setOk(e.currentTarget.naturalWidth > 0)} onError={() => setOk(false)} />
}

export function LanguageArt({ code, native, photo = true, className = '' }: { code: string; native?: string; photo?: boolean; className?: string }) {
  const cfg = ART[code] ?? FALLBACK
  const [skyTop, skyBottom, sun, far, near, lm] = TONES[cfg.tone]
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const Landmark = LANDMARK[cfg.kind]
  return (
    <span className={`lg-art ${className}`} aria-hidden>
      <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" style={{ ['--lm' as string]: lm }} focusable="false">
        <defs>
          <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={skyTop} /><stop offset="1" stopColor={skyBottom} /></linearGradient>
          <radialGradient id={`${id}g`}><stop offset="0" stopColor={sun} stopOpacity=".95" /><stop offset="1" stopColor={sun} stopOpacity="0" /></radialGradient>
        </defs>
        <rect width="320" height="200" fill={`url(#${id}s)`} />
        {cfg.tone === 'dusk' && range(14).map((i) => <circle key={i} cx={(i * 47) % 320} cy={(i * 29) % 70 + 8} r={i % 3 ? 0.9 : 1.5} fill="#fff" opacity=".7" />)}
        <circle cx="252" cy="52" r="58" fill={`url(#${id}g)`} /><circle cx="252" cy="52" r="20" fill={sun} />
        <g className="lg-cloud lg-cloud-a" fill="#fff" opacity=".85"><ellipse cx="70" cy="40" rx="30" ry="9" /><ellipse cx="92" cy="34" rx="20" ry="9" /></g>
        <g className="lg-cloud lg-cloud-b" fill="#fff" opacity=".7"><ellipse cx="214" cy="84" rx="26" ry="7" /><ellipse cx="232" cy="79" rx="16" ry="7" /></g>
        <path d="M0 132q60-34 130-8t120-10 70 14v72H0z" fill={far} opacity=".75" />
        <g className="lg-landmark" fill="var(--lm)"><Landmark /></g>
        <path d="M0 158q80-22 170-4t150-6v52H0z" fill={near} />
        {native && <text x="14" y="190" fontSize="46" fontWeight="700" fill="#fff" opacity=".22" aria-hidden="true">{[...native][0]}</text>}
      </svg>
      {photo && <Photo code={code} />}
    </span>
  )
}
