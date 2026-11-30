import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Group } from 'three'

/**
 * Lumo built from primitives (no model files): body, belly, scarf, eyes that blink, cheeks, sprout and a star emblem.
 * `follow` turns him toward the pointer; `animate` switches floating and blinking (off for reduced motion).
 */
export function LumoBody({ animate, follow = false, color = '#9a8be9', arms = false, wave = false, glow = false }: { animate: boolean; follow?: boolean; color?: string; arms?: boolean; wave?: boolean; glow?: boolean }) {
  const root = useRef<Group>(null)
  const eyes = useRef<Group>(null)
  const armR = useRef<Group>(null)
  useFrame((s) => {
    const r = root.current
    if (!r) return
    const t = s.clock.elapsedTime
    if (animate) r.position.y = Math.sin(t * 1.8) * 0.08
    if (follow) {
      r.rotation.y += (s.pointer.x * 0.7 - r.rotation.y) * 0.08
      r.rotation.x += (s.pointer.y * -0.3 - r.rotation.x) * 0.08
    }
    if (eyes.current) eyes.current.scale.y = animate && t % 4.2 > 4.05 ? 0.1 : 1
    if (armR.current) armR.current.rotation.z = wave && animate ? -1.0 + Math.sin(t * 7) * 0.45 : -0.35
  })
  return (
    <group ref={root}>
      <mesh scale={[1, 0.95, 0.95]} castShadow>
        <sphereGeometry args={[1, 40, 32]} />
        <meshStandardMaterial color={color} roughness={0.35} emissive={glow ? color : "#000000"} emissiveIntensity={glow ? 0.25 : 0} />
      </mesh>
      {arms && (
        <>
          <mesh position={[-1.0, -0.15, 0.1]} rotation={[0, 0, 0.35]} scale={[0.35, 0.55, 0.35]}>
            <sphereGeometry args={[0.6, 20, 16]} />
            <meshStandardMaterial color={color} roughness={0.35} />
          </mesh>
          <group ref={armR} position={[0.95, 0.0, 0.1]}>
            <mesh position={[0.25, -0.25, 0]} scale={[0.35, 0.6, 0.35]}>
              <sphereGeometry args={[0.6, 20, 16]} />
              <meshStandardMaterial color={color} roughness={0.35} />
            </mesh>
          </group>
        </>
      )}
      <mesh position={[0, -0.28, 0.62]} scale={[0.7, 0.55, 0.45]}>
        <sphereGeometry args={[1, 28, 24]} />
        <meshStandardMaterial color="#f1edff" roughness={0.5} />
      </mesh>
      <mesh position={[0, -0.72, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.78, 0.14, 16, 48]} />
        <meshStandardMaterial color="#ff927e" roughness={0.45} />
      </mesh>
      <group ref={eyes}>
        {[-0.36, 0.36].map((x) => (
          <group key={x} position={[x, 0.2, 0.84]}>
            <mesh scale={[1, 1.15, 0.5]}>
              <sphereGeometry args={[0.22, 24, 20]} />
              <meshStandardMaterial color="#ffffff" roughness={0.2} />
            </mesh>
            <mesh position={[0, -0.02, 0.1]}>
              <sphereGeometry args={[0.11, 16, 14]} />
              <meshStandardMaterial color="#29264f" roughness={0.2} />
            </mesh>
          </group>
        ))}
      </group>
      {[-0.62, 0.62].map((x) => (
        <mesh key={x} position={[x, -0.1, 0.72]} scale={[1, 0.7, 0.3]}>
          <sphereGeometry args={[0.16, 16, 12]} />
          <meshStandardMaterial color="#ff927e" />
        </mesh>
      ))}
      <mesh position={[0, 1.08, 0]}>
        <cylinderGeometry args={[0.04, 0.05, 0.3, 10]} />
        <meshStandardMaterial color="#2f9e6b" />
      </mesh>
      <mesh position={[-0.2, 1.3, 0]} rotation={[0, 0, 0.7]} scale={[1, 0.45, 0.35]}>
        <sphereGeometry args={[0.24, 18, 14]} />
        <meshStandardMaterial color="#73d6a1" />
      </mesh>
      <mesh position={[0.2, 1.32, 0]} rotation={[0, 0, -0.7]} scale={[1, 0.45, 0.35]}>
        <sphereGeometry args={[0.24, 18, 14]} />
        <meshStandardMaterial color="#a8ecc7" />
      </mesh>
      <mesh position={[0, -0.28, 0.98]} scale={[1, 1, 0.5]}>
        <octahedronGeometry args={[0.13, 0]} />
        <meshStandardMaterial color="#8fd0e0" emissive="#8fd0e0" emissiveIntensity={0.6} />
      </mesh>
    </group>
  )
}
