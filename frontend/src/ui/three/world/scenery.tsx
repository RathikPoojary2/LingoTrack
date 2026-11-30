import { createContext, useContext, useMemo, useRef, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import { Float } from '@react-three/drei'
import { CatmullRomCurve3, Vector3, type Group } from 'three'
import { ISLAND_RADIUS, TOP, type IslandSpec, type Vec3 } from './layout'

/** Whether the world may animate (false for reduced motion: everything is drawn once, still). */
export const AnimContext = createContext(true)
export const useAnimate = () => useContext(AnimContext)

/** Small deterministic pseudo-random generator so scenery is identical on every render and in every browser. */
function rng(seed: number) {
  let s = seed * 9301 + 49297
  return () => {
    s = (s * 9301 + 49297) % 233280
    return s / 233280
  }
}

export function Tree({ position, scale = 1, color = '#3fb27f', phase = 0 }: { position: Vec3; scale?: number; color?: string; phase?: number }) {
  const ref = useRef<Group>(null)
  const animate = useAnimate()
  useFrame((s) => {
    if (animate && ref.current) ref.current.rotation.z = Math.sin(s.clock.elapsedTime * 1.2 + phase) * 0.04
  })
  return (
    <group ref={ref} position={position} scale={scale}>
      <mesh position={[0, 0.25, 0]} castShadow>
        <cylinderGeometry args={[0.08, 0.12, 0.5, 8]} />
        <meshStandardMaterial color="#a0724d" flatShading />
      </mesh>
      <mesh position={[0, 0.85, 0]} castShadow>
        <coneGeometry args={[0.5, 0.9, 9]} />
        <meshStandardMaterial color={color} flatShading />
      </mesh>
      <mesh position={[0, 1.3, 0]} castShadow>
        <coneGeometry args={[0.36, 0.7, 9]} />
        <meshStandardMaterial color={color} flatShading />
      </mesh>
    </group>
  )
}

function House({ position, roof, scale = 1 }: { position: Vec3; roof: string; scale?: number }) {
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.35, 0]} castShadow>
        <boxGeometry args={[0.9, 0.7, 0.8]} />
        <meshStandardMaterial color="#f6f9fd" flatShading />
      </mesh>
      <mesh position={[0, 0.95, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
        <coneGeometry args={[0.78, 0.6, 4]} />
        <meshStandardMaterial color={roof} flatShading />
      </mesh>
      <mesh position={[0, 0.25, 0.41]}>
        <boxGeometry args={[0.22, 0.4, 0.04]} />
        <meshStandardMaterial color="#a0724d" />
      </mesh>
      <mesh position={[0.28, 0.45, 0.41]}>
        <boxGeometry args={[0.16, 0.16, 0.04]} />
        <meshStandardMaterial color="#8fd0e0" emissive="#8fd0e0" emissiveIntensity={0.9} />
      </mesh>
    </group>
  )
}

function Library({ position }: { position: Vec3 }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.7, 0]} castShadow>
        <boxGeometry args={[2.2, 1.4, 1.3]} />
        <meshStandardMaterial color="#f6f9fd" flatShading />
      </mesh>
      <mesh position={[0, 1.8, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
        <coneGeometry args={[1.75, 1.0, 4]} />
        <meshStandardMaterial color="#7560d9" flatShading />
      </mesh>
      {[-0.7, 0, 0.7].map((x) => (
        <mesh key={x} position={[x, 0.65, 0.67]}>
          <boxGeometry args={[0.32, 0.7, 0.04]} />
          <meshStandardMaterial color={x === 0 ? '#ffd45a' : '#9fd8f7'} emissive={x === 0 ? '#ffd45a' : '#6cc4f2'} emissiveIntensity={0.7} />
        </mesh>
      ))}
    </group>
  )
}

function CrystalCluster({ position }: { position: Vec3 }) {
  const animate = useAnimate()
  const ref = useRef<Group>(null)
  useFrame((s) => {
    if (animate && ref.current) ref.current.rotation.y = s.clock.elapsedTime * 0.6
  })
  return (
    <group position={position} ref={ref}>
      {([['#73c9f2', 0, 0, 0.55], ['#ff927e', 0.35, 0.1, 0.38], ['#c4baf6', -0.3, 0.05, 0.42]] as const).map(([c, x, z, h], i) => (
        <mesh key={i} position={[x, h * 0.9, z]} scale={[0.5, h * 1.6, 0.5]} castShadow>
          <octahedronGeometry args={[0.5, 0]} />
          <meshStandardMaterial color={c} emissive={c} emissiveIntensity={0.45} flatShading />
        </mesh>
      ))}
    </group>
  )
}

export function Castle({ position, scale = 1 }: { position: Vec3; scale?: number }) {
  const flags = useRef<Group>(null)
  const animate = useAnimate()
  useFrame((s) => {
    if (animate && flags.current) flags.current.children.forEach((f, i) => { f.rotation.y = Math.sin(s.clock.elapsedTime * 2 + i) * 0.35 })
  })
  const tower = (x: number, z: number, h: number, r: number, roof: string) => (
    <group key={`${x}${z}`} position={[x, 0, z]}>
      <mesh position={[0, h / 2, 0]} castShadow>
        <cylinderGeometry args={[r, r * 1.08, h, 14]} />
        <meshStandardMaterial color="#f6f9fd" flatShading />
      </mesh>
      <mesh position={[0, h + r * 0.9, 0]} castShadow>
        <coneGeometry args={[r * 1.3, r * 2.2, 14]} />
        <meshStandardMaterial color={roof} flatShading />
      </mesh>
    </group>
  )
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.9, 0]} castShadow>
        <boxGeometry args={[2.6, 1.8, 1.8]} />
        <meshStandardMaterial color="#fff0d9" flatShading />
      </mesh>
      {tower(-1.5, 0.9, 2.6, 0.36, '#ff927e')}
      {tower(1.5, 0.9, 2.6, 0.36, '#ff927e')}
      {tower(-1.5, -0.9, 2.2, 0.32, '#73c9f2')}
      {tower(1.5, -0.9, 2.2, 0.32, '#73c9f2')}
      {tower(0, 0, 3.9, 0.62, '#7560d9')}
      <mesh position={[0, 0.55, 0.93]}>
        <boxGeometry args={[0.7, 1.1, 0.06]} />
        <meshStandardMaterial color="#5a46c4" />
      </mesh>
      {[-0.9, 0.9].map((x) => (
        <mesh key={x} position={[x, 1.1, 0.93]}>
          <boxGeometry args={[0.22, 0.4, 0.05]} />
          <meshStandardMaterial color="#8fd0e0" emissive="#8fd0e0" emissiveIntensity={0.9} />
        </mesh>
      ))}
      <mesh position={[0, 6.15, 0]}>
        <sphereGeometry args={[0.2, 16, 16]} />
        <meshStandardMaterial color="#8fd0e0" emissive="#8fd0e0" emissiveIntensity={1.4} />
      </mesh>
      <group ref={flags}>
        {([[-1.5, 3.9, 0.9], [1.5, 3.9, 0.9]] as const).map(([x, y, z], i) => (
          <mesh key={i} position={[x + 0.18, y + 0.35, z]}>
            <planeGeometry args={[0.36, 0.2]} />
            <meshStandardMaterial color="#ff6f61" side={2} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

function Waterfall({ position, height = 4.2 }: { position: Vec3; height?: number }) {
  const drops = useRef<Group>(null)
  const animate = useAnimate()
  useFrame((s) => {
    if (!animate || !drops.current) return
    drops.current.children.forEach((c, i) => {
      c.position.y = -((s.clock.elapsedTime * 1.8 + i * 0.55) % height)
    })
  })
  return (
    <group position={position}>
      <mesh position={[0, -height / 2, 0]}>
        <boxGeometry args={[0.55, height, 0.12]} />
        <meshStandardMaterial color="#bfe8fb" transparent opacity={0.62} emissive="#8fd2f6" emissiveIntensity={0.35} />
      </mesh>
      <group ref={drops}>
        {Array.from({ length: 7 }, (_, i) => (
          <mesh key={i} position={[((i % 3) - 1) * 0.15, -i * 0.5, 0.08]}>
            <sphereGeometry args={[0.06, 8, 8]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
        ))}
      </group>
      <mesh position={[0, -height - 0.05, 0]}>
        <sphereGeometry args={[0.5, 16, 12]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.8} />
      </mesh>
    </group>
  )
}

/** Cartoon cloud puffs were replaced by the page-wide realistic sky (ui/CloudShader.tsx), so 3D scenes add none. */
export function CloudPuff(props: { position: Vec3; scale?: number; speed?: number; range?: number }) {
  void props
  return null
}

/** A floating island: grass top, rocky underside with dangling crystals, and the landmark chosen by the section kind. */
export function Island({ spec, children, float = false }: { spec: IslandSpec; children?: ReactNode; float?: boolean }) {
  const r = spec.radius
  const animate = useAnimate()
  const rand = useMemo(() => rng(spec.index + 3), [spec.index])
  const trees = useMemo(() => {
    const out: { p: Vec3; s: number; c: string }[] = []
    const count = spec.kind === 'woods' ? 12 : spec.kind === 'village' ? 4 : 5
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2
      const d = r * (0.62 + rand() * 0.3)
      // keep the front band free for the portals
      const x = Math.cos(a) * d
      const z = Math.sin(a) * d
      if (z > -r * 0.3) continue
      out.push({ p: [x, TOP, z], s: 0.7 + rand() * 0.7, c: rand() > 0.5 ? '#3fb27f' : '#52c28c' })
    }
    return out
  }, [rand, r, spec.kind])
  const body = (
    <group position={spec.center}>
      <mesh position={[0, -r * 0.62, 0]} rotation={[Math.PI, 0, 0]} castShadow>
        <coneGeometry args={[r * 0.95, r * 1.25, 9, 1]} />
        <meshStandardMaterial color="#8f7cd6" flatShading />
      </mesh>
      <mesh position={[r * 0.35, -r * 0.55, r * 0.2]} rotation={[Math.PI, 0.4, 0]} castShadow>
        <coneGeometry args={[r * 0.4, r * 0.8, 7, 1]} />
        <meshStandardMaterial color="#a392e6" flatShading />
      </mesh>
      <mesh position={[0, 0, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[r, r * 0.95, 0.5, 30]} />
        <meshStandardMaterial color="#6fd39a" flatShading />
      </mesh>
      <mesh position={[0, -0.1, 0]}>
        <cylinderGeometry args={[r * 1.01, r * 0.97, 0.12, 30]} />
        <meshStandardMaterial color="#f3e3b0" />
      </mesh>
      {[-1, 1].map((sx) => (
        <mesh key={sx} position={[sx * r * 0.55, -r * 1.15, 0.2]} scale={[0.35, 0.9, 0.35]} rotation={[Math.PI, 0, 0]}>
          <octahedronGeometry args={[0.5, 0]} />
          <meshStandardMaterial color="#73c9f2" emissive="#73c9f2" emissiveIntensity={0.5} flatShading />
        </mesh>
      ))}
      {trees.map((t, i) => <Tree key={i} position={t.p} scale={t.s} color={t.c} phase={i} />)}
      {spec.kind === 'library' && <><Library position={[0, TOP, -r * 0.55]} /><CrystalCluster position={[-r * 0.65, TOP, -r * 0.3]} /><CrystalCluster position={[r * 0.7, TOP, -r * 0.2]} /></>}
      {spec.kind === 'village' && (<><House position={[-r * 0.55, TOP, -r * 0.5]} roof="#ff927e" /><House position={[0, TOP, -r * 0.62]} roof="#7560d9" scale={1.1} /><House position={[r * 0.55, TOP, -r * 0.48]} roof="#73c9f2" /></>)}
      {spec.kind === 'woods' && <House position={[r * 0.1, TOP, -r * 0.62]} roof="#ff927e" scale={0.9} />}
      <Waterfall position={[r * 0.78, -0.2, r * 0.3]} height={r * 1.4} />
      {children}
    </group>
  )
  return float && animate ? (
    <Float speed={1.4} floatIntensity={0.5} rotationIntensity={0} floatingRange={[-0.1, 0.1]}>{body}</Float>
  ) : (
    body
  )
}

/** The grand castle on its own far island: scenery for the "Sky Castle" that is not part of the course yet (not clickable). */
export function CastleIsland({ center, radius }: { center: Vec3; radius: number }) {
  const spec: IslandSpec = { index: 9, sectionId: 'castle', slug: 'castle', title: 'Sky Castle', kind: 'portal', center, radius }
  return (
    <Island spec={spec} float>
      <Castle position={[0, TOP, 0]} scale={0.95} />
    </Island>
  )
}

/** Small decorative islands at other heights and distances. */
export function FarIslands({ width }: { width: number }) {
  const spots: [Vec3, number][] = [
    [[-width * 0.62, 5.5, -6], 1.3], [[width * 0.6, 6.5, -7], 1.5], [[-width * 0.3, 8.5, -14], 1.1], [[width * 0.38, 3.5, -13], 1.2], [[0, -4.5, -4], 1.6],
  ]
  return (
    <>
      {spots.map(([c, r], i) => (
        <Island key={i} spec={{ index: 20 + i, sectionId: `far-${i}`, slug: 'far', title: '', kind: 'portal', center: c, radius: r }} float>
          <Tree position={[0, TOP, 0]} scale={0.8} phase={i} />
        </Island>
      ))}
    </>
  )
}

/** Rope bridge planks between neighbouring islands. */
export function Bridges({ islands }: { islands: IslandSpec[] }) {
  return (
    <>
      {islands.slice(1).map((b, i) => {
        const a = islands[i]
        const from = new Vector3(a.center[0] + ISLAND_RADIUS * 0.94, a.center[1] + TOP, a.center[2] + 0.5)
        const to = new Vector3(b.center[0] - ISLAND_RADIUS * 0.94, b.center[1] + TOP, b.center[2] + 0.5)
        const planks = 9
        return (
          <group key={b.sectionId}>
            {Array.from({ length: planks }, (_, k) => {
              const t = (k + 0.5) / planks
              const p = from.clone().lerp(to, t)
              p.y += Math.sin(t * Math.PI) * 0.25 - 0.08
              return (
                <mesh key={k} position={p} rotation={[0, Math.atan2(to.z - from.z, to.x - from.x) * -1 + Math.PI / 2, 0]} castShadow>
                  <boxGeometry args={[0.8, 0.07, 0.28]} />
                  <meshStandardMaterial color="#c98f5b" flatShading />
                </mesh>
              )
            })}
          </group>
        )
      })}
    </>
  )
}

/** The luminous winding path: a glowing ribbon through the portals in course order with lights travelling along it. */
export function GlowPath({ points }: { points: Vec3[] }) {
  const animate = useAnimate()
  const curve = useMemo(() => (points.length > 1 ? new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, 'catmullrom', 0.4) : null), [points])
  const runners = useRef<Group>(null)
  useFrame((s) => {
    if (!animate || !curve || !runners.current) return
    runners.current.children.forEach((c, i) => {
      const t = ((s.clock.elapsedTime * 0.04 + i / 6) % 1)
      c.position.copy(curve.getPointAt(t))
    })
  })
  if (!curve) return null
  return (
    <group>
      <mesh>
        <tubeGeometry args={[curve, Math.max(24, points.length * 20), 0.1, 8, false]} />
        <meshStandardMaterial color="#d9f1f7" emissive="#ffd45a" emissiveIntensity={0.9} />
      </mesh>
      <mesh>
        <tubeGeometry args={[curve, Math.max(24, points.length * 20), 0.22, 8, false]} />
        <meshBasicMaterial color="#8fd0e0" transparent opacity={0.22} />
      </mesh>
      <group ref={runners}>
        {Array.from({ length: 6 }, (_, i) => (
          <mesh key={i}>
            <sphereGeometry args={[0.14, 12, 12]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
        ))}
      </group>
    </group>
  )
}

