import { useEffect, useId } from 'react'
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react'

/* ------------------------------------------------------------------------------------------------------------------
   The LingoTrack fantasy world: original layered SVG scenery (no image weight, no external assets).
   Everything here is decoration. Units, order and lock state always come from the backend; a scene is only chosen by the
   section slug (see sceneForSection), and unknown sections simply get the portal scene.
   ------------------------------------------------------------------------------------------------------------------ */
export type SceneKind = 'cloudhaven' | 'woods' | 'library' | 'village' | 'portal' | 'caverns' | 'treasure' | 'workshop' | 'castle'

export function sceneForSection(slug: string): SceneKind {
  if (slug === 'foundation') return 'woods'
  if (slug === 'everyday-life') return 'library'
  if (slug === 'out-and-about') return 'village'
  return 'portal'
}

const INK = '#29264f'

const SKY: Record<SceneKind, [string, string]> = {
  cloudhaven: ['#86d0f5', '#e8f5ff'],
  woods: ['#92d9f2', '#dcf6e6'],
  library: ['#b3a9f4', '#f3e8ff'],
  village: ['#ffc9a3', '#fff0d9'],
  portal: ['#c3b4ff', '#94d6f6'],
  caverns: ['#8d7bd6', '#c9bcf7'],
  treasure: ['#ffe4a0', '#ffcfc2'],
  workshop: ['#ffd9a8', '#f3e6ff'],
  castle: ['#8fd0f5', '#fff0d6'],
}

/** Cartoon clouds were replaced by the page-wide realistic sky (ui/CloudShader.tsx), so scenes draw none. */
function Cloud(props: { x: number; y: number; s?: number; o?: number }) {
  void props
  return null
}

function Isle({ x, y, w = 130, grass = '#73d6a1', children }: { x: number; y: number; w?: number; grass?: string; children?: React.ReactNode }) {
  const h = w * 0.55
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="bob-slow">
      <path d={`M${-w / 2} 0 Q${-w / 2 + 8} ${h * 0.5} ${-w * 0.12} ${h * 0.85} Q0 ${h * 1.15} ${w * 0.1} ${h * 0.85} Q${w / 2 - 8} ${h * 0.5} ${w / 2} 0Z`} fill="#b4a5ea" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      <path d={`M${-w * 0.22} ${h * 0.5} Q${-w * 0.1} ${h * 0.8} 0 ${h * 0.9}`} stroke="#8d7bd0" strokeWidth="3" fill="none" strokeLinecap="round" />
      <ellipse cx="0" cy="0" rx={w / 2} ry={w * 0.12} fill={grass} stroke={INK} strokeWidth="2.5" />
      <ellipse cx={-w * 0.12} cy={-w * 0.03} rx={w * 0.26} ry={w * 0.05} fill="#fff" opacity="0.28" />
      {children}
      </g>
    </g>
  )
}

function Tree({ x, y, s = 1, c = '#3fb27f' }: { x: number; y: number; s?: number; c?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} stroke={INK} strokeWidth="2.2" strokeLinejoin="round">
      <rect x="-3" y="-12" width="6" height="14" rx="2" fill="#a0724d" />
      <circle cx="0" cy="-26" r="17" fill={c} />
      <circle cx="-9" cy="-16" r="11" fill={c} />
      <circle cx="10" cy="-17" r="11" fill={c} />
      <circle cx="-4" cy="-31" r="5" fill="#fff" opacity="0.35" stroke="none" />
    </g>
  )
}

function Tower({ x, y, w, h, roof = '#7560d9', wall = '#f6f9fd' }: { x: number; y: number; w: number; h: number; roof?: string; wall?: string }) {
  return (
    <g stroke={INK} strokeWidth="2.4" strokeLinejoin="round">
      <rect x={x - w / 2} y={y - h} width={w} height={h} fill={wall} />
      <path d={`M${x - w / 2 - 4} ${y - h} L${x} ${y - h - w * 0.95} L${x + w / 2 + 4} ${y - h}Z`} fill={roof} />
      <rect x={x - 3} y={y - h * 0.7} width="6" height={h * 0.2} rx="3" fill="#ffd45a" stroke="none" />
      <path d={`M${x} ${y - h - w * 0.95} V${y - h - w * 0.95 - 12}`} />
      <path d={`M${x} ${y - h - w * 0.95 - 12} l12 4 -12 4z`} fill="#ff927e" />
    </g>
  )
}

function Castle({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <Tower x={-34} y={0} w={22} h={44} roof="#ff927e" />
      <Tower x={34} y={0} w={22} h={40} roof="#ff927e" />
      <Tower x={0} y={0} w={30} h={62} />
      <path d="M-14 0 V-12 a14 14 0 0 1 28 0 V0Z" fill="#7560d9" stroke={INK} strokeWidth="2.4" />
    </g>
  )
}

function Waterfall({ x, y, h = 90 }: { x: number; y: number; h?: number }) {
  return (
    <g className="fall" transform={`translate(${x} ${y})`}>
      <path d={`M-9 0 H9 L12 ${h} H-12Z`} fill="#bfe8fb" stroke="#7cc6ea" strokeWidth="2" opacity="0.92" />
      <path d={`M-3 4 V${h - 6} M4 2 V${h - 10}`} stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="8 10" />
      <ellipse cx="0" cy={h + 4} rx="22" ry="7" fill="#fff" opacity="0.7" />
    </g>
  )
}

function Hut({ x, y, w = 46, roof = '#ff927e', wall = '#f6f9fd' }: { x: number; y: number; w?: number; roof?: string; wall?: string }) {
  return (
    <g stroke={INK} strokeWidth="2.4" strokeLinejoin="round">
      <rect x={x - w / 2} y={y - w * 0.55} width={w} height={w * 0.55} fill={wall} />
      <path d={`M${x - w / 2 - 5} ${y - w * 0.55} L${x} ${y - w * 1.0} L${x + w / 2 + 5} ${y - w * 0.55}Z`} fill={roof} />
      <rect x={x - 5} y={y - w * 0.32} width="10" height={w * 0.32} rx="2" fill="#a0724d" />
      <rect x={x + w * 0.2} y={y - w * 0.45} width="8" height="8" rx="2" fill="#ffd45a" stroke="none" />
    </g>
  )
}

function Crystal({ x, y, s = 1, c = '#73c9f2' }: { x: number; y: number; s?: number; c?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className="bob-fast">
        <path d="M0 -22 L9 -6 L0 16 L-9 -6Z" fill={c} stroke={INK} strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M0 -22 L0 16 M-9 -6 H9" stroke="#fff" strokeWidth="1.6" opacity="0.6" />
      </g>
    </g>
  )
}

function Star({ x, y, s = 1, c = '#8fd0e0' }: { x: number; y: number; s?: number; c?: string }) {
  return <path className="twinkle" transform={`translate(${x} ${y}) scale(${s})`} d="M0 -8 L2.4 -2.4 L8 0 L2.4 2.4 L0 8 L-2.4 2.4 L-8 0 L-2.4 -2.4Z" fill={c} stroke={INK} strokeWidth="1" strokeLinejoin="round" />
}

export function RegionScene({ kind, className = '' }: { kind: SceneKind; className?: string }) {
  const id = useId().replace(/:/g, '')
  const [top, bottom] = SKY[kind]
  return (
    <svg className={`region-scene ${className}`} viewBox="0 0 800 220" preserveAspectRatio="xMidYMid slice" aria-hidden focusable="false">
      <defs>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="1" stopColor={bottom} />
        </linearGradient>
        <radialGradient id={`${id}g`}>
          <stop offset="0" stopColor="#e3f3f8" stopOpacity="0.95" />
          <stop offset="1" stopColor="#e3f3f8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}p`}>
          <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
          <stop offset="0.45" stopColor="#c4baf6" stopOpacity="0.85" />
          <stop offset="1" stopColor="#7560d9" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="660" cy="56" r="84" fill={`url(#${id}g)`} />
      <circle cx="660" cy="56" r="24" fill="#e3f3f8" />
      <g className="drift"><Cloud x={110} y={44} s={1.1} /><Cloud x={420} y={30} s={0.8} o={0.8} /></g>
      <g className="drift-slow"><Cloud x={300} y={78} s={0.7} o={0.7} /><Cloud x={720} y={104} s={0.9} o={0.85} /></g>

      {kind === 'cloudhaven' && (
        <>
          <Isle x={150} y={120} w={90}><Tree x={-14} y={0} s={0.7} /></Isle>
          <Isle x={640} y={106} w={80} grass="#a8ecc7"><Tree x={8} y={0} s={0.6} c="#52c28c" /></Isle>
          <Isle x={400} y={134} w={190}>
            <Castle x={20} y={-4} s={0.8} />
            <Tree x={-60} y={0} s={0.8} />
            <Tree x={-42} y={2} s={0.6} c="#52c28c" />
          </Isle>
          <Waterfall x={330} y={146} h={70} />
        </>
      )}
      {kind === 'woods' && (
        <>
          <path d="M0 150 Q140 108 280 144 T560 136 T800 142 V220 H0Z" fill="#9be0b8" />
          <g><Tree x={60} y={170} s={1.1} c="#52c28c" /><Tree x={120} y={176} s={0.9} /><Tree x={210} y={166} s={1.2} c="#3fb27f" /><Tree x={290} y={174} s={0.8} /></g>
          <g><Tree x={520} y={168} s={1.2} c="#52c28c" /><Tree x={600} y={176} s={0.95} /><Tree x={690} y={166} s={1.15} c="#3fb27f" /><Tree x={760} y={172} s={0.9} /></g>
          <path d="M0 196 Q200 176 400 194 T800 184 V220 H0Z" fill="#73d6a1" />
          <g className="twinkle-slow" fill="#fff6a8"><circle cx="170" cy="150" r="3" /><circle cx="330" cy="168" r="2.4" /><circle cx="470" cy="150" r="3" /><circle cx="640" cy="142" r="2.4" /></g>
          <Isle x={400} y={78} w={86}><Hut x={0} y={-2} w={34} /></Isle>
        </>
      )}
      {kind === 'library' && (
        <>
          <path d="M0 160 Q200 128 420 156 T800 146 V220 H0Z" fill="#cdbff7" />
          <g stroke={INK} strokeWidth="2.6" strokeLinejoin="round">
            <rect x="290" y="92" width="220" height="86" fill="#f6f9fd" />
            <path d="M276 92 L400 40 L524 92Z" fill="#7560d9" />
            <g fill="#bde4fb"><path d="M312 178 v-44 a14 14 0 0 1 28 0 v44Z" /><path d="M386 178 v-52 a14 14 0 0 1 28 0 v52Z" fill="#ffd45a" /><path d="M460 178 v-44 a14 14 0 0 1 28 0 v44Z" /></g>
          </g>
          <Crystal x={230} y={90} s={1.1} /><Crystal x={575} y={84} s={0.9} c="#ff927e" /><Crystal x={160} y={126} s={0.7} c="#73d6a1" />
          <g stroke={INK} strokeWidth="2"><rect className="bob-fast" x="600" y="118" width="30" height="22" rx="3" fill="#ff927e" /><rect x="606" y="112" width="30" height="22" rx="3" fill="#8fd0e0" /></g>
          <path d="M0 198 Q200 182 400 196 T800 188 V220 H0Z" fill="#b6a3f0" />
          <Star x={100} y={60} /><Star x={540} y={44} s={0.8} /><Star x={740} y={170} s={0.7} />
        </>
      )}
      {kind === 'village' && (
        <>
          <path d="M0 150 Q200 120 420 148 T800 138 V220 H0Z" fill="#b4e3a0" />
          <Hut x={90} y={178} w={64} roof="#ff927e" /><Hut x={210} y={184} w={52} roof="#7560d9" /><Hut x={560} y={182} w={60} roof="#73c9f2" /><Hut x={690} y={178} w={66} roof="#ff927e" />
          <path d="M290 190 Q400 140 510 190" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" />
          <path d="M290 190 Q400 130 510 190" fill="none" stroke="#a0724d" strokeWidth="9" strokeLinecap="round" opacity="0.9" />
          <g className="twinkle-slow"><circle cx="360" cy="160" r="4" fill="#ffd45a" stroke={INK} strokeWidth="1.6" /><circle cx="440" cy="160" r="4" fill="#ffd45a" stroke={INK} strokeWidth="1.6" /></g>
          <path d="M0 202 Q200 188 400 200 T800 194 V220 H0Z" fill="#8fd18a" />
          <Tree x={30} y={196} s={0.9} c="#52c28c" /><Tree x={760} y={198} s={0.8} />
        </>
      )}
      {kind === 'portal' && (
        <>
          <path d="M0 160 Q200 130 400 156 T800 146 V220 H0Z" fill="#b6a3f0" />
          <ellipse cx="400" cy="116" rx="86" ry="62" fill={`url(#${id}p)`} className="glow-pulse" />
          <ellipse cx="400" cy="116" rx="52" ry="68" fill="none" stroke="#7560d9" strokeWidth="10" />
          <ellipse cx="400" cy="116" rx="52" ry="68" fill="none" stroke="#fff" strokeWidth="3" opacity="0.7" />
          <ellipse cx="400" cy="116" rx="40" ry="56" fill="#c4baf6" opacity="0.55" />
          <Star x={300} y={70} /><Star x={510} y={60} s={0.8} /><Star x={470} y={150} s={0.6} />
          <path d="M0 198 Q200 182 400 196 T800 188 V220 H0Z" fill="#9a8be9" />
        </>
      )}
      {kind === 'caverns' && (
        <>
          <path d="M0 0 H800 V30 Q700 60 640 40 T480 36 T300 50 T120 36 T0 52Z" fill="#6f5dbd" />
          <path d="M120 0 l14 56 14 -56Z M430 0 l12 70 12 -70Z M640 0 l10 48 10 -48Z" fill="#8d7bd6" stroke={INK} strokeWidth="2" />
          <path d="M0 170 Q200 140 420 168 T800 156 V220 H0Z" fill="#a898ec" />
          <Crystal x={180} y={150} s={1.3} /><Crystal x={240} y={162} s={0.8} c="#ff927e" /><Crystal x={600} y={146} s={1.2} c="#73d6a1" /><Crystal x={660} y={160} s={0.8} />
          <g fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity="0.8" className="glow-pulse"><path d="M360 110 q10 -18 0 -36" /><path d="M380 118 q16 -26 0 -52" /><path d="M404 126 q22 -34 0 -68" /></g>
        </>
      )}
      {kind === 'workshop' && (
        <>
          <path d="M0 168 Q200 146 420 166 T800 156 V220 H0Z" fill="#e8cfa6" />
          <g stroke={INK} strokeWidth="2.6" strokeLinejoin="round">
            <rect x="250" y="150" width="300" height="22" rx="6" fill="#c98f5b" />
            <rect x="270" y="170" width="16" height="36" fill="#a0724d" /><rect x="514" y="170" width="16" height="36" fill="#a0724d" />
            <rect x="330" y="120" width="140" height="32" rx="6" fill="#f6f9fd" />
          </g>
          <g fontWeight="700" fill="#7560d9" fontSize="22" textAnchor="middle"><circle cx="360" cy="136" r="7" /><rect x="394" y="129" width="12" height="14" rx="2" /><path d="M434 143 l6 -14 l6 14Z" /></g>
          <g className="glow-pulse" fill="#8fd0e0" stroke={INK} strokeWidth="1.5"><circle cx="210" cy="120" r="9" /><circle cx="590" cy="108" r="7" /></g>
          <Crystal x={170} y={150} s={0.9} c="#c4baf6" /><Crystal x={640} y={146} s={1} c="#ff927e" />
          <Star x={120} y={60} /><Star x={690} y={70} s={0.8} />
        </>
      )}
      {kind === 'castle' && (
        <>
          <Isle x={400} y={150} w={260}>
            <Castle x={0} y={-4} s={1.3} />
            <Tree x={-90} y={0} s={0.8} /><Tree x={90} y={2} s={0.8} c="#52c28c" />
          </Isle>
          <Isle x={110} y={96} w={90}><Tree x={0} y={0} s={0.6} /></Isle>
          <Isle x={700} y={110} w={100} grass="#a8ecc7"><Tree x={0} y={0} s={0.6} c="#52c28c" /></Isle>
          <Star x={250} y={50} s={1.2} /><Star x={560} y={44} /><Star x={400} y={30} s={0.9} />
        </>
      )}
      {kind === 'treasure' && (
        <>
          <path d="M0 164 Q200 134 420 160 T800 150 V220 H0Z" fill="#f6c7b8" />
          <g stroke={INK} strokeWidth="2.6" strokeLinejoin="round">
            <rect x="330" y="124" width="140" height="64" rx="10" fill="#ffb86b" />
            <path d="M330 140 a70 30 0 0 1 140 0Z" fill="#ff927e" />
            <rect x="388" y="136" width="24" height="26" rx="5" fill="#8fd0e0" />
          </g>
          <Star x={250} y={96} s={1.4} /><Star x={560} y={84} s={1.2} /><Star x={420} y={64} s={1.6} /><Star x={170} y={150} s={0.8} /><Star x={650} y={150} s={0.9} />
          <path d="M0 200 Q200 184 400 198 T800 190 V220 H0Z" fill="#f2a998" />
        </>
      )}
    </svg>
  )
}

/* ------------------------------------------------------------------------------------------------------------------
   Landing hero world: a big floating island with a castle and waterfall, small islands, a glowing portal and a winding path
   toward it. Layers shift slightly with the pointer on desktop (fine pointer, motion allowed); on touch devices and for
   reduced-motion users it stays still.
   ------------------------------------------------------------------------------------------------------------------ */
/** Pointer parallax for scenery layers: three depths, fine pointers only, off for reduced motion. */
export function useParallax(strength = 1) {
  const reduce = useReducedMotion()
  const mx = useMotionValue(0)
  const my = useMotionValue(0)
  const sx = useSpring(mx, { stiffness: 60, damping: 18 })
  const sy = useSpring(my, { stiffness: 60, damping: 18 })
  const far = { x: useTransform(sx, [-1, 1], [-8 * strength, 8 * strength]), y: useTransform(sy, [-1, 1], [-4 * strength, 4 * strength]) }
  const mid = { x: useTransform(sx, [-1, 1], [-18 * strength, 18 * strength]), y: useTransform(sy, [-1, 1], [-8 * strength, 8 * strength]) }
  const near = { x: useTransform(sx, [-1, 1], [-34 * strength, 34 * strength]), y: useTransform(sy, [-1, 1], [-14 * strength, 14 * strength]) }
  useEffect(() => {
    if (reduce || typeof window === 'undefined' || !window.matchMedia?.('(pointer: fine)').matches) return
    const onMove = (e: PointerEvent) => {
      mx.set((e.clientX / window.innerWidth) * 2 - 1)
      my.set((e.clientY / window.innerHeight) * 2 - 1)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => window.removeEventListener('pointermove', onMove)
  }, [reduce, mx, my])
  return { reduce, far, mid, near }
}

export function HeroWorld() {
  const { reduce, far, mid, near } = useParallax(1)
  const id = useId().replace(/:/g, '')
  return (
    <svg className="hero-world" viewBox="0 0 1200 720" preserveAspectRatio="xMidYMid slice" aria-hidden focusable="false">
      <defs>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6cc4f2" />
          <stop offset="0.6" stopColor="#bfe6fb" />
          <stop offset="1" stopColor="#e6eff8" />
        </linearGradient>
        <radialGradient id={`${id}g`}>
          <stop offset="0" stopColor="#e3f3f8" stopOpacity="0.95" />
          <stop offset="1" stopColor="#e3f3f8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}p`}>
          <stop offset="0" stopColor="#fff" stopOpacity="1" />
          <stop offset="0.4" stopColor="#c4baf6" stopOpacity="0.9" />
          <stop offset="1" stopColor="#7560d9" stopOpacity="0" />
        </radialGradient>
      </defs>

      <motion.g style={reduce ? undefined : far}>
        <g className="drift"><Cloud x={160} y={110} s={1.8} /><Cloud x={620} y={70} s={1.3} o={0.85} /></g>
        <g className="drift-slow"><Cloud x={900} y={250} s={1.5} o={0.8} /><Cloud x={80} y={330} s={1.2} o={0.8} /></g>
        <Isle x={330} y={96} w={140}><Tree x={-26} y={0} s={1.1} /><Tree x={10} y={2} s={0.8} c="#52c28c" /></Isle>
        <Isle x={1100} y={250} w={110} grass="#a8ecc7"><Tree x={10} y={0} s={0.9} c="#52c28c" /></Isle>
        <Star x={430} y={160} s={1.6} /><Star x={760} y={220} s={1.2} /><Star x={90} y={470} s={1} />
      </motion.g>

      <motion.g style={reduce ? undefined : mid}>
        <Isle x={760} y={380} w={430}>
          <g transform="translate(40 -10)"><Castle x={0} y={0} s={2.1} /></g>
          <Tree x={-170} y={4} s={1.6} /><Tree x={-130} y={8} s={1.2} c="#52c28c" /><Tree x={-100} y={10} s={1} />
          <Tree x={150} y={8} s={1.3} c="#52c28c" />
        </Isle>
        <Waterfall x={620} y={412} h={200} />
        <ellipse cx="620" cy="622" rx="60" ry="14" fill="#fff" opacity="0.55" />
        <Cloud x={620} y={650} s={1.9} o={0.95} />
      </motion.g>

      <motion.g style={reduce ? undefined : near}>
        <g transform="translate(1010 580)">
          <ellipse cx="0" cy="20" rx="120" ry="22" fill="#73d6a1" stroke={INK} strokeWidth="3" />
          <ellipse cx="0" cy="-40" rx="110" ry="130" fill={`url(#${id}p)`} className="glow-pulse" />
          <ellipse cx="0" cy="-40" rx="62" ry="96" fill="none" stroke="#7560d9" strokeWidth="16" />
          <ellipse cx="0" cy="-40" rx="62" ry="96" fill="none" stroke="#fff" strokeWidth="4" opacity="0.7" />
          <ellipse cx="0" cy="-40" rx="46" ry="78" fill="#c4baf6" opacity="0.6" />
          <Star x={-84} y={-120} s={1.4} /><Star x={90} y={-100} s={1.1} />
        </g>
        <path d="M300 700 C 460 620, 560 700, 720 640 S 900 610, 960 590" fill="none" stroke="#f6f9fd" strokeWidth="26" strokeLinecap="round" />
        <path d="M300 700 C 460 620, 560 700, 720 640 S 900 610, 960 590" fill="none" stroke="#7560d9" strokeWidth="5" strokeLinecap="round" strokeDasharray="2 16" />
      </motion.g>
    </svg>
  )
}

/* ------------------------------------------------------------------------------------------------------------------
   The dashboard world: one island per course section (landmark chosen by the section scene), clouds and waterfalls between
   them, and two faded far-off lands that are not part of the course yet. Quest nodes are placed over the islands by
   WorldMap; this component is scenery only.
   ------------------------------------------------------------------------------------------------------------------ */
function Landmark({ kind, x, y }: { kind: SceneKind; x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {kind === 'woods' && (<><Tree x={-120} y={0} s={2.2} /><Tree x={-60} y={6} s={1.6} c="#52c28c" /><Tree x={110} y={4} s={2} c="#52c28c" /><Hut x={30} y={0} w={90} /></>)}
      {kind === 'library' && (
        <g stroke={INK} strokeWidth="3" strokeLinejoin="round">
          <rect x="-110" y="-110" width="220" height="110" fill="#f6f9fd" />
          <path d="M-126 -110 L0 -190 L126 -110Z" fill="#7560d9" />
          <g fill="#bde4fb"><path d="M-84 0 v-60 a18 18 0 0 1 36 0 v60Z" /><path d="M-18 0 v-70 a18 18 0 0 1 36 0 v70Z" fill="#ffd45a" /><path d="M48 0 v-60 a18 18 0 0 1 36 0 v60Z" /></g>
        </g>
      )}
      {kind === 'village' && (<><Hut x={-110} y={0} w={92} roof="#ff927e" /><Hut x={10} y={4} w={80} roof="#7560d9" /><Hut x={120} y={0} w={96} roof="#73c9f2" /><Tree x={-190} y={6} s={1.5} /></>)}
      {kind !== 'woods' && kind !== 'library' && kind !== 'village' && (
        <g><ellipse cx="0" cy="-90" rx="60" ry="84" fill="none" stroke="#7560d9" strokeWidth="14" /><ellipse cx="0" cy="-90" rx="44" ry="68" fill="#c4baf6" opacity="0.6" /></g>
      )}
    </g>
  )
}

export function WorldBackdrop({ kinds }: { kinds: SceneKind[] }) {
  const { reduce, far, mid, near } = useParallax(0.7)
  const id = useId().replace(/:/g, '')
  const n = Math.max(1, kinds.length)
  return (
    <svg className="world-backdrop" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden focusable="false">
      <defs>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6cc4f2" /><stop offset="0.62" stopColor="#c3e7fb" /><stop offset="1" stopColor="#e6eff8" />
        </linearGradient>
        <radialGradient id={`${id}g`}><stop offset="0" stopColor="#e3f3f8" stopOpacity="0.95" /><stop offset="1" stopColor="#e3f3f8" stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="1400" cy="120" r="200" fill={`url(#${id}g)`} /><circle cx="1400" cy="120" r="46" fill="#e3f3f8" />
      <motion.g style={reduce ? undefined : far}>
        <g className="drift"><Cloud x={220} y={110} s={2} /><Cloud x={760} y={70} s={1.5} o={0.85} /><Cloud x={1180} y={200} s={1.7} o={0.85} /></g>
        <g className="drift-slow"><Cloud x={480} y={300} s={1.4} o={0.7} /><Cloud x={1480} y={380} s={1.6} o={0.8} /></g>
        <g opacity="0.55"><Isle x={170} y={190} w={150} grass="#bfe8d4"><Tree x={0} y={0} s={0.9} c="#7fcfa6" /></Isle></g>
        <g opacity="0.55"><Isle x={1430} y={250} w={150} grass="#bfe8d4"><Castle x={0} y={-2} s={0.9} /></Isle></g>
        <Star x={560} y={170} s={1.6} /><Star x={980} y={130} s={1.3} /><Star x={90} y={520} s={1} />
      </motion.g>
      <motion.g style={reduce ? undefined : mid}>
        {kinds.map((k, i) => {
          const cx = ((i + 0.5) / n) * 1600
          const w = Math.min(520, 1400 / n)
          return (
            <g key={i}>
              <Isle x={cx} y={560} w={w}><Landmark kind={k} x={0} y={-8} /></Isle>
              <Waterfall x={cx + w * 0.3} y={580} h={190} />
              <Cloud x={cx + w * 0.3} y={790} s={1.5} o={0.95} />
            </g>
          )
        })}
      </motion.g>
      <motion.g style={reduce ? undefined : near}>
        <Cloud x={120} y={830} s={2.4} o={0.95} /><Cloud x={1480} y={850} s={2.6} o={0.95} />
      </motion.g>
    </svg>
  )
}

/* Tiny drifting lights (fireflies, stars, runes). Fixed positions: nothing random in render, so it is stable and cheap. */
const SPARK_SPOTS = [
  [8, 22, 0], [18, 64, 1.2], [29, 38, 2.1], [41, 80, 0.6], [53, 18, 1.8], [64, 56, 2.6], [74, 30, 0.9], [84, 72, 1.5], [92, 40, 2.3], [47, 48, 3],
] as const
export function Sparkles({ count = 10, className = '' }: { count?: number; className?: string }) {
  return (
    <span className={`sparkles ${className}`} aria-hidden>
      {SPARK_SPOTS.slice(0, count).map(([x, y, d], i) => (
        <i key={i} style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${d}s` }} />
      ))}
    </span>
  )
}
