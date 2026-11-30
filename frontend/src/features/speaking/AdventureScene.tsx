import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Sparkles } from '@react-three/drei'
import type { Group, Mesh } from 'three'
import { LumoBody } from '../../ui/three/Lumo3D'
import { AnimContext, CloudPuff, Island, Tree, useAnimate } from '../../ui/three/world/scenery'
import { TOP } from '../../ui/three/world/layout'

/**
 * The speaking world: a small, light 3D scene of a floating island with a friendly tutor (Lumo), flowers, castles and drifting
 * clouds, drawn over the SVG sky. Everything is built from primitives (no model files, no paid assets) and it reacts to REAL session
 * events only: `partnerTalking` is true while the tutor's audio is playing, `learnerTalking` while the microphone hears speech and
 * `live` while the Gemini Live session is open. Nothing here simulates a conversation.
 *
 * Performance: no shadows, capped pixel ratio, low-poly geometry, a handful of sparkles, and the render loop stops when the scene is
 * off screen or the tab is hidden. With reduced motion it is drawn once and only redrawn when a real state changes.
 */
export interface AdventureSceneProps {
  /** `stage`: the wide setup scene; `call`: a close-up of the tutor for the live conversation. */
  variant?: 'stage' | 'call'
  partnerTalking: boolean
  learnerTalking: boolean
  live: boolean
  animate: boolean
  onFail: () => void
}

type Vec3 = [number, number, number]

function Flower({ position, color, scale = 1 }: { position: Vec3; color: string; scale?: number }) {
  const ref = useRef<Group>(null)
  const animate = useAnimate()
  useFrame((s) => {
    if (animate && ref.current) ref.current.rotation.z = Math.sin(s.clock.elapsedTime * 1.6 + position[0] * 3) * 0.08
  })
  return (
    <group ref={ref} position={position} scale={scale}>
      <mesh position={[0, 0.16, 0]}>
        <cylinderGeometry args={[0.012, 0.016, 0.32, 5]} />
        <meshStandardMaterial color="#3fb27f" />
      </mesh>
      <mesh position={[0, 0.34, 0]}>
        <sphereGeometry args={[0.085, 10, 8]} />
        <meshStandardMaterial color={color} roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.34, 0.07]}>
        <sphereGeometry args={[0.035, 8, 6]} />
        <meshStandardMaterial color="#8fd0e0" />
      </mesh>
    </group>
  )
}

/** A ring that glows around the tutor while the learner's microphone is live (real session state). */
function ListeningRing({ position, on }: { position: Vec3; on: boolean }) {
  const ref = useRef<Mesh>(null)
  const animate = useAnimate()
  useFrame((s) => {
    const m = ref.current
    if (!m) return
    m.scale.setScalar(on ? 1 + (animate ? Math.sin(s.clock.elapsedTime * 4) * 0.08 : 0) : 0.001)
  })
  return (
    <mesh ref={ref} position={position} rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[1.25, 0.04, 10, 40]} />
      <meshBasicMaterial color="#73d6a1" />
    </mesh>
  )
}

/** The tutor's body language: it bounces and stretches while the tutor's audio plays, tilts toward the learner while they speak. */
function Talker({ talking, listening, children }: { talking: boolean; listening: boolean; children: ReactNode }) {
  const ref = useRef<Group>(null)
  const animate = useAnimate()
  useFrame((s) => {
    const g = ref.current
    if (!g) return
    const t = s.clock.elapsedTime
    const bounce = animate && talking ? Math.abs(Math.sin(t * 9)) : 0
    g.scale.set(1 + bounce * 0.03, 1 + bounce * 0.07, 1 + bounce * 0.03)
    g.position.y = bounce * 0.12
    g.rotation.z += ((animate && listening ? Math.sin(t * 2) * 0.1 : 0) - g.rotation.z) * 0.1
  })
  return <group ref={ref}>{children}</group>
}

/** Soft sway of the whole scene toward the pointer. Off for reduced motion. */
function Sway({ children, animate }: { children: ReactNode; animate: boolean }) {
  const ref = useRef<Group>(null)
  useFrame((s) => {
    if (!animate || !ref.current) return
    ref.current.rotation.y += (s.pointer.x * 0.12 - ref.current.rotation.y) * 0.04
  })
  return <group ref={ref}>{children}</group>
}

const FLOWERS: [Vec3, string, number][] = [
  [[-1.5, TOP, 0.9], '#ff6fa5', 1.2], [[-1.2, TOP, 1.3], '#ffd24a', 1], [[1.5, TOP, 1.0], '#ff927e', 1.1], [[1.9, TOP, 0.5], '#c4baf6', 1.2],
  [[-0.5, TOP, 1.7], '#ffffff', 0.9], [[0.7, TOP, 1.6], '#ff6fa5', 1], [[-1.9, TOP, 0.2], '#8fd0e0', 1],
]

function World({ partnerTalking, learnerTalking, live, animate }: Omit<AdventureSceneProps, 'onFail'>) {
  return (
    <AnimContext.Provider value={animate}>
      <ambientLight intensity={1.25} />
      <directionalLight position={[4, 7, 5]} intensity={2.1} color="#eaf3fa" />
      <hemisphereLight args={['#bfe6ff', '#d7e6f5', 0.7]} />
      <Sway animate={animate}>
        {/* the tutor's island with Lumo, flowers and a tree */}
        <Island spec={{ index: 51, sectionId: 'tutor', slug: 'tutor', title: '', kind: 'portal', center: [0, -2.25, 0], radius: 2.7 }} float>
          <group position={[0, TOP + 1.05, 0]} rotation={[0, -0.2, 0]}>
            <Talker talking={partnerTalking} listening={learnerTalking}>
              <LumoBody animate={animate} color="#f2994a" arms wave={partnerTalking || (!live && !learnerTalking)} glow={live} follow={false} />
            </Talker>
          </group>
          <ListeningRing position={[0, TOP + 1.05, 0]} on={live && !partnerTalking} />
          {FLOWERS.map(([p, c, s], i) => <Flower key={i} position={p} color={c} scale={s} />)}
          <Tree position={[2.0, TOP, -0.6]} scale={1.1} color="#52c28c" phase={1} />
        </Island>
      </Sway>
      <CloudPuff position={[-4.2, 0.9, -3]} scale={1.1} speed={0.1} range={1.2} />
      <CloudPuff position={[4.4, 2.2, -5]} scale={1.3} speed={0.08} range={1.5} />
      <CloudPuff position={[0.5, -4.2, -1]} scale={2} speed={0.07} range={1.2} />
      <Sparkles count={28} scale={[9, 5, 4]} position={[0, 0.4, 0]} size={4} speed={animate ? 0.35 : 0} color="#ffd986" opacity={0.9} />
    </AnimContext.Provider>
  )
}

export default function AdventureScene(props: AdventureSceneProps) {
  const [visible, setVisible] = useState(true)
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = host.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.01 })
    io.observe(el)
    const onVis = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVis)
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', onVis) }
  }, [])
  return (
    <div ref={host} className="ad-canvas-host">
      <Canvas
        dpr={[1, 1.5]}
        frameloop={!visible ? 'never' : props.animate ? 'always' : 'demand'}
        camera={{ position: props.variant === 'call' ? [0, -0.15, 6.3] : [0, 1.4, 10.2], fov: 38, near: 0.1, far: 80 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'default' }}
        onCreated={({ gl }) => gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); props.onFail() })}
      >
        <World {...props} />
      </Canvas>
    </div>
  )
}
