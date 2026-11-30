import { useRef } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { MathUtils, type Group, type Mesh, type MeshStandardMaterial } from 'three'
import { LumoBody } from '../Lumo3D'
import { STATUS_COLOR, type PortalSpec } from './layout'
import { useAnimate } from './scenery'

interface Props {
  spec: PortalSpec
  selected: boolean
  recommended: boolean
  hovered: boolean
  onHover: (id: string | null) => void
  onSelect: (id: string) => void
}

/**
 * One learning unit as a glowing portal standing on its island. Colour and behaviour come from the unit status the server reported:
 * completed (green, still), in progress (purple, pulsing), available (golden), locked (faded blue, hidden behind cloud puffs).
 * The 3D meshes react to hover and click (raycast). A real HTML button for each portal is projected on top by World3D so the same
 * action is reachable by keyboard and screen readers. Selecting never unlocks anything: entering is decided by the server status in WorldMap.
 */
export function Portal({ spec, selected, recommended, hovered, onHover, onSelect }: Props) {
  const animate = useAnimate()
  const root = useRef<Group>(null)
  const swirl = useRef<Mesh>(null)
  const ring = useRef<Mesh>(null)
  const arrow = useRef<Group>(null)
  const color = STATUS_COLOR[spec.status]
  const locked = spec.status === 'locked'
  const active = spec.status === 'in_progress' || recommended

  useFrame((s, dt) => {
    const t = s.clock.elapsedTime
    const target = (selected ? 1.22 : hovered ? 1.12 : 1) * 0.82
    if (root.current) {
      const k = animate ? Math.min(1, dt * 10) : 1
      const sc = MathUtils.lerp(root.current.scale.x, target, k)
      root.current.scale.setScalar(sc)
    }
    if (!animate) return
    if (swirl.current) swirl.current.rotation.z = locked ? 0 : t * 1.4
    if (ring.current) {
      const m = ring.current.material as MeshStandardMaterial
      m.emissiveIntensity = (locked ? 0.15 : 0.7) + (active ? Math.sin(t * 3) * 0.35 : 0) + (hovered ? 0.4 : 0)
    }
    if (arrow.current) arrow.current.position.y = 1.35 + Math.sin(t * 3) * 0.12
  })

  const stop = (e: ThreeEvent<PointerEvent | MouseEvent>) => e.stopPropagation()
  const pointerOver = (e: ThreeEvent<PointerEvent>) => { stop(e); onHover(spec.unitId); document.body.style.cursor = 'pointer' }
  const pointerOut = (e: ThreeEvent<PointerEvent>) => { stop(e); onHover(null); document.body.style.cursor = '' }
  const click = (e: ThreeEvent<MouseEvent>) => { stop(e); if (e.delta < 6) onSelect(spec.unitId) }

  return (
    <group position={spec.position} onPointerOver={pointerOver} onPointerOut={pointerOut} onClick={click}>
      <group ref={root}>
        {/* base pad */}
        <mesh position={[0, -0.95, 0]} receiveShadow>
          <cylinderGeometry args={[0.7, 0.8, 0.12, 24]} />
          <meshStandardMaterial color={locked ? '#dcd8ee' : '#f6f9fd'} />
        </mesh>
        <mesh ref={ring} castShadow>
          <torusGeometry args={[0.78, 0.1, 16, 48]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.7} roughness={0.35} />
        </mesh>
        <mesh ref={swirl}>
          <circleGeometry args={[0.68, 40]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={locked ? 0.1 : 0.6} transparent opacity={locked ? 0.35 : 0.6} side={2} />
        </mesh>
        {!locked && (
          <mesh position={[0, 0, 0.02]}>
            <torusGeometry args={[0.4, 0.04, 12, 32]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.8} />
          </mesh>
        )}
        {spec.status === 'completed' && (
          <mesh position={[0, 0, 0.05]} rotation={[0, 0, -0.6]}>
            <boxGeometry args={[0.5, 0.1, 0.05]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
        )}
        {locked && (
          <group position={[0, -0.7, 0.2]}>
            {([[0, 0, 0, 0.4], [-0.4, -0.05, 0.05, 0.3], [0.4, -0.03, 0, 0.32]] as const).map(([x, y, z, r], i) => (
              <mesh key={i} position={[x, y, z]}>
                <sphereGeometry args={[r, 14, 12]} />
                <meshStandardMaterial color="#ffffff" transparent opacity={0.95} />
              </mesh>
            ))}
          </group>
        )}
        {recommended && (
          <group ref={arrow} position={[0, 1.35, 0]}>
            <mesh rotation={[Math.PI, 0, 0]}>
              <coneGeometry args={[0.22, 0.45, 12]} />
              <meshStandardMaterial color="#ff6f61" emissive="#ff6f61" emissiveIntensity={0.8} />
            </mesh>
          </group>
        )}
      </group>
      {recommended && (
        <group position={[1.15, -0.15, 0.4]} scale={0.42}>
          <LumoBody animate={animate} />
        </group>
      )}
      {recommended && <pointLight color="#ffd45a" intensity={6} distance={5} position={[0, 0.5, 1]} />}

    </group>
  )
}
