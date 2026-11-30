import { useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import type { Group, Mesh } from 'three'
import { LumoBody } from './Lumo3D'

/* Real-time 3D (three.js via React Three Fiber): actual geometry, lights and per-frame animation. Lazy loaded by Showcase3D. */

function Sparkle({ radius, speed, phase, size }: { radius: number; speed: number; phase: number; size: number }) {
  const ref = useRef<Mesh>(null)
  useFrame((s) => {
    const m = ref.current
    if (!m) return
    const a = s.clock.elapsedTime * speed + phase
    m.position.set(Math.cos(a) * radius, Math.sin(a * 1.3) * 0.5, Math.sin(a) * radius)
  })
  return (
    <mesh ref={ref}>
      <octahedronGeometry args={[size, 0]} />
      <meshStandardMaterial color="#8fd0e0" emissive="#8fd0e0" emissiveIntensity={0.9} />
    </mesh>
  )
}

export function GemScene({ color, animate }: { color: string; animate: boolean }) {
  const group = useRef<Group>(null)
  useFrame((s, dt) => {
    const g = group.current
    if (!g) return
    if (animate) {
      g.rotation.y += dt * 0.9
      g.position.y = Math.sin(s.clock.elapsedTime * 1.6) * 0.1
    }
    g.rotation.x = s.pointer.y * -0.35
    g.rotation.z = s.pointer.x * 0.2
  })
  return (
    <>
      <ambientLight intensity={0.9} />
      <directionalLight position={[3, 4, 5]} intensity={2.2} />
      <pointLight position={[-3, -1, 2]} intensity={14} color="#ff927e" />
      <group ref={group}>
        <mesh scale={[0.85, 1.35, 0.85]}>
          <octahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color={color} roughness={0.12} metalness={0.15} flatShading emissive={color} emissiveIntensity={0.22} />
        </mesh>
        <mesh scale={[0.9, 1.4, 0.9]}>
          <octahedronGeometry args={[1, 0]} />
          <meshBasicMaterial color="#ffffff" wireframe transparent opacity={0.35} />
        </mesh>
        <Sparkle radius={1.5} speed={1.1} phase={0} size={0.09} />
        <Sparkle radius={1.7} speed={0.8} phase={2.1} size={0.07} />
        <Sparkle radius={1.4} speed={1.4} phase={4.2} size={0.08} />
      </group>
    </>
  )
}

/** A small 3D Lumo that floats, blinks and turns toward the pointer. */
export function LumoScene({ animate }: { animate: boolean }) {
  return (
    <>
      <ambientLight intensity={1} />
      <directionalLight position={[2, 3, 4]} intensity={2.2} />
      <pointLight position={[-3, 0, 2]} intensity={10} color="#73c9f2" />
      <LumoBody animate={animate} follow />
    </>
  )
}

export default function Scene3D({ kind, color, animate, onFail }: { kind: 'gem' | 'lumo'; color: string; animate: boolean; onFail: () => void }) {
  return (
    <Canvas
      dpr={[1, 1.75]}
      frameloop={animate ? 'always' : 'demand'}
      camera={{ position: [0, 0, kind === 'gem' ? 4.4 : 4.6], fov: 38 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
      onCreated={({ gl }) => gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onFail() })}
    >
      {kind === 'gem' ? <GemScene color={color} animate={animate} /> : <LumoScene animate={animate} />}
    </Canvas>
  )
}
