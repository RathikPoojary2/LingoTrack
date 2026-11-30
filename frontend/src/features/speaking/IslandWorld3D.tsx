import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Line, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'

/** One land on the 3D map. `x` and `y` are the same percent positions the flat map uses, so both lay the islands out alike. */
export interface IslandSpot { id: string; name: string; count: number; here: boolean; x: number; y: number }

export interface IslandWorld3DProps {
  spots: IslandSpot[]
  selected: string
  onSelect: (id: string) => void
  animate: boolean
  onFail: () => void
}

/**
 * The adventure map in 3D (three.js through React Three Fiber, helpers from drei): five floating islands built from simple shapes, a glowing dotted path
 * between them, drifting clouds and a name tag on each island. Pick an island by clicking it or its tag; drag to look around a little. Nothing is downloaded:
 * every shape is made here. Reduced motion stops the bobbing and the drifting and draws a frame only when something changes.
 */
const toWorld = (s: IslandSpot): [number, number, number] => [(s.x - 50) * 0.15, 0, (s.y - 46) * 0.05]

const TAG_AT = new THREE.Vector3(0, -0.55, 1.3) // where an island's name tag hangs, relative to the island
const BASE = 0.85 // islands are drawn a little smaller than their 1.0 size so they do not crowd each other
type Tags = MutableRefObject<Record<string, HTMLElement | null>>
const GRASS = '#6cc36a'
const ROCK = '#8a7ba3'

function House({ at, roof = '#d6564a', s = 1 }: { at: [number, number, number]; roof?: string; s?: number }) {
  return (
    <group position={at} scale={s}>
      <mesh position={[0, 0.16, 0]}><boxGeometry args={[0.42, 0.32, 0.36]} /><meshStandardMaterial color="#f4e2c0" /></mesh>
      <mesh position={[0, 0.42, 0]} rotation={[0, Math.PI / 4, 0]}><coneGeometry args={[0.36, 0.28, 4]} /><meshStandardMaterial color={roof} /></mesh>
    </group>
  )
}

function Tree({ at, s = 1 }: { at: [number, number, number]; s?: number }) {
  return (
    <group position={at} scale={s}>
      <mesh position={[0, 0.1, 0]}><cylinderGeometry args={[0.04, 0.05, 0.2, 6]} /><meshStandardMaterial color="#6b4a2f" /></mesh>
      <mesh position={[0, 0.38, 0]}><coneGeometry args={[0.2, 0.46, 7]} /><meshStandardMaterial color="#2f9a5a" /></mesh>
      <mesh position={[0, 0.58, 0]}><coneGeometry args={[0.15, 0.34, 7]} /><meshStandardMaterial color="#3fb56b" /></mesh>
    </group>
  )
}

function Tower({ at, h = 0.7, r = 0.14, roof = '#3a64c8', wall = '#efe3c8' }: { at: [number, number, number]; h?: number; r?: number; roof?: string; wall?: string }) {
  return (
    <group position={at}>
      <mesh position={[0, h / 2, 0]}><cylinderGeometry args={[r, r * 1.08, h, 10]} /><meshStandardMaterial color={wall} /></mesh>
      <mesh position={[0, h + r * 1.2, 0]}><coneGeometry args={[r * 1.35, r * 2.6, 10]} /><meshStandardMaterial color={roof} /></mesh>
    </group>
  )
}

function Landmark({ id }: { id: string }) {
  switch (id) {
    case 'village':
      return (
        <group>
          <House at={[-0.5, 0.15, 0.25]} /><House at={[0.35, 0.15, 0.4]} roof="#e08a3c" s={0.9} /><House at={[0.1, 0.15, -0.45]} roof="#b94a5a" s={0.85} />
          <group position={[-0.25, 0.15, -0.3]}>
            <mesh position={[0, 0.34, 0]}><cylinderGeometry args={[0.15, 0.22, 0.68, 10]} /><meshStandardMaterial color="#f2e8d5" /></mesh>
            <mesh position={[0, 0.74, 0]}><coneGeometry args={[0.2, 0.2, 10]} /><meshStandardMaterial color="#a8553a" /></mesh>
            <group position={[0, 0.5, 0.2]} rotation={[0, 0, 0.5]}>
              {[0, 1, 2, 3].map((i) => <mesh key={i} rotation={[0, 0, (i * Math.PI) / 2]} position={[0, 0, 0]}><boxGeometry args={[0.06, 0.62, 0.02]} /><meshStandardMaterial color="#fff6e7" /></mesh>)}
            </group>
          </group>
          <Tree at={[0.7, 0.15, -0.2]} s={0.8} />
        </group>
      )
    case 'harbour':
      return (
        <group>
          <mesh position={[0.2, 0.17, 0.4]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.8, 24]} /><meshStandardMaterial color="#3aa6d8" transparent opacity={0.9} /></mesh>
          <group position={[-0.55, 0.15, -0.2]}>
            <mesh position={[0, 0.5, 0]}><cylinderGeometry args={[0.11, 0.18, 1, 12]} /><meshStandardMaterial color="#ffffff" /></mesh>
            <mesh position={[0, 0.42, 0]}><cylinderGeometry args={[0.135, 0.15, 0.2, 12]} /><meshStandardMaterial color="#d6564a" /></mesh>
            <mesh position={[0, 1.08, 0]}><sphereGeometry args={[0.12, 12, 12]} /><meshStandardMaterial color="#ffe08a" emissive="#ffd25a" emissiveIntensity={1.2} /></mesh>
            <mesh position={[0, 1.26, 0]}><coneGeometry args={[0.15, 0.18, 12]} /><meshStandardMaterial color="#d6564a" /></mesh>
          </group>
          <House at={[0.6, 0.15, -0.35]} roof="#3a64c8" s={0.9} />
          <group position={[0.15, 0.2, 0.45]}>
            <mesh><boxGeometry args={[0.5, 0.1, 0.18]} /><meshStandardMaterial color="#8a5a3a" /></mesh>
            <mesh position={[0, 0.3, 0]}><boxGeometry args={[0.03, 0.5, 0.03]} /><meshStandardMaterial color="#5b3d28" /></mesh>
            <mesh position={[0.08, 0.32, 0]}><boxGeometry args={[0.24, 0.36, 0.015]} /><meshStandardMaterial color="#fff6e7" /></mesh>
          </group>
        </group>
      )
    case 'academy':
      return (
        <group>
          <mesh position={[0, 0.5, 0]}><boxGeometry args={[0.7, 0.7, 0.55]} /><meshStandardMaterial color="#efe3c8" /></mesh>
          <mesh position={[0, 0.98, 0]} rotation={[0, Math.PI / 4, 0]}><coneGeometry args={[0.55, 0.4, 4]} /><meshStandardMaterial color="#3a64c8" /></mesh>
          <mesh position={[0, 0.45, 0.28]}><boxGeometry args={[0.2, 0.3, 0.02]} /><meshStandardMaterial color="#ffd25a" emissive="#ffb830" emissiveIntensity={0.8} /></mesh>
          {([[-0.55, -0.4], [0.55, -0.4], [-0.55, 0.4], [0.55, 0.4]] as [number, number][]).map(([x, z]) => <Tower key={`${x}${z}`} at={[x, 0.15, z]} h={0.55} r={0.11} />)}
          <Tower at={[0, 1.1, 0]} h={0.3} r={0.09} roof="#ffd25a" />
        </group>
      )
    case 'forest':
      return (
        <group>
          {([[-0.6, 0.1, -0.1, 1.2], [0.5, 0.15, 0.3, 1], [-0.1, 0.1, 0.5, 0.9], [0.1, 0.1, -0.5, 1.3], [0.75, 0.1, -0.35, 0.8], [-0.7, 0.1, 0.45, 0.8]] as [number, number, number, number][])
            .map(([x, y, z, s], i) => <Tree key={i} at={[x, y + 0.05, z]} s={s * 1.4} />)}
          <mesh position={[0.05, 0.3, 0]}><sphereGeometry args={[0.13, 16, 16]} /><meshStandardMaterial color="#9af7e6" emissive="#42d6c2" emissiveIntensity={1.4} /></mesh>
        </group>
      )
    default: // citadel
      return (
        <group>
          <mesh position={[0, 0.4, 0]}><boxGeometry args={[1.1, 0.5, 0.7]} /><meshStandardMaterial color="#8d7f98" /></mesh>
          {([[-0.6, -0.4], [0.6, -0.4], [-0.6, 0.4], [0.6, 0.4]] as [number, number][]).map(([x, z]) => <Tower key={`${x}${z}`} at={[x, 0.15, z]} h={0.8} r={0.14} roof="#c2412e" wall="#a89bb4" />)}
          <Tower at={[0, 0.65, 0]} h={0.7} r={0.16} roof="#c2412e" wall="#b5a8c0" />
          <mesh position={[0.05, 1.5, 0]}><sphereGeometry args={[0.1, 12, 12]} /><meshStandardMaterial color="#ff9a3c" emissive="#ff7a1c" emissiveIntensity={1.6} /></mesh>
        </group>
      )
  }
}

function Island({ spot, index, selected, animate, onSelect, tags }: { spot: IslandSpot; index: number; selected: boolean; animate: boolean; onSelect: (id: string) => void; tags: Tags }) {
  const ref = useRef<THREE.Group>(null)
  const ring = useRef<THREE.Mesh>(null)
  const [hot, setHot] = useState(false)
  const [x, , z] = toWorld(spot)
  const { camera, size } = useThree()
  useFrame((s) => {
    const g = ref.current
    if (!g) return
    const t = s.clock.elapsedTime
    g.position.y = animate ? Math.sin(t * 0.8 + index * 1.3) * 0.12 : 0
    const want = BASE * (selected ? 1.14 : hot ? 1.08 : 1)
    g.scale.setScalar(g.scale.x + (want - g.scale.x) * 0.15)
    if (ring.current && animate) ring.current.rotation.z += 0.01
    const el = tags.current[spot.id]
    if (el) { // the name tag is an ordinary page element that follows its island on screen
      const v = TAG_AT.clone().multiplyScalar(g.scale.x).add(new THREE.Vector3(x, g.position.y, z)).project(camera)
      el.style.transform = `translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px) translate(-50%, -50%)`
      el.style.visibility = 'visible'
    }
  })
  return (
    <group position={[x, 0, z]}>
      <group
        ref={ref}
        scale={BASE}
        onClick={(e) => { e.stopPropagation(); onSelect(spot.id) }}
        onPointerOver={(e) => { e.stopPropagation(); setHot(true); document.body.style.cursor = 'pointer' }}
        onPointerOut={() => { setHot(false); document.body.style.cursor = '' }}
      >
        <mesh position={[0, -0.95, 0]} rotation={[Math.PI, 0, 0]}><coneGeometry args={[1.35, 1.9, 9]} /><meshStandardMaterial color={ROCK} flatShading /></mesh>
        <mesh position={[0, 0, 0]}><cylinderGeometry args={[1.45, 1.35, 0.3, 28]} /><meshStandardMaterial color={GRASS} /></mesh>
        <Landmark id={spot.id} />
        {(selected || spot.here) && (
          <mesh ref={ring} position={[0, 0.17, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <torusGeometry args={[1.5, 0.035, 8, 56]} /><meshBasicMaterial color={selected ? '#ffe08a' : '#9af7e6'} />
          </mesh>
        )}
      </group>
    </group>
  )
}

function Cloud({ at, s, speed, animate }: { at: [number, number, number]; s: number; speed: number; animate: boolean }) {
  const ref = useRef<THREE.Group>(null)
  useFrame((st) => { if (ref.current && animate) ref.current.position.x = at[0] + Math.sin(st.clock.elapsedTime * speed) * 1.2 })
  return (
    <group ref={ref} position={at} scale={s}>
      {([[0, 0, 0, 0.5], [0.45, -0.05, 0.1, 0.38], [-0.45, -0.05, 0, 0.36], [0.1, 0.18, 0, 0.34]] as [number, number, number, number][]).map(([x, y, z, r], i) => (
        <mesh key={i} position={[x, y, z]}><sphereGeometry args={[r, 14, 14]} /><meshStandardMaterial color="#ffffff" transparent opacity={0.8} /></mesh>
      ))}
    </group>
  )
}

function Scene({ spots, selected, onSelect, animate, tags }: Omit<IslandWorld3DProps, 'onFail'> & { tags: Tags }) {
  const { camera, size, controls } = useThree()
  // pull the camera back on a narrow screen so all five islands always fit across it
  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height)
    const d = Math.max(10.8, 8.2 / (Math.tan(THREE.MathUtils.degToRad(19)) * aspect))
    camera.position.set(0, d * 0.56, d)
    camera.lookAt(0, 0, 0)
    ;(controls as { update?: () => void } | null)?.update?.()
  }, [camera, size.width, size.height, controls])
  const route = useMemo(() => {
    const pts = spots.map((s) => { const [x, , z] = toWorld(s); return new THREE.Vector3(x, 0.4, z) })
    if (pts.length < 2) return [] as THREE.Vector3[]
    return new THREE.CatmullRomCurve3(pts).getPoints(90)
  }, [spots])
  return (
    <>
      <ambientLight intensity={0.85} />
      <directionalLight position={[6, 9, 6]} intensity={1.7} />
      <directionalLight position={[-6, 3, -4]} intensity={0.5} color="#9fd3ff" />
      <hemisphereLight args={['#bfe3ff', '#4a3f6a', 0.5]} />
      {route.length > 0 && <Line points={route} color="#bffcf2" lineWidth={2.2} dashed dashSize={0.18} gapSize={0.28} transparent opacity={0.9} />}
      {spots.map((s, i) => <Island key={s.id} spot={s} index={i} selected={selected === s.id} animate={animate} onSelect={onSelect} tags={tags} />)}
      <Cloud at={[-6.4, 1.6, -2.2]} s={1.2} speed={0.12} animate={animate} />
      <Cloud at={[1.5, 2.3, -3]} s={1} speed={0.09} animate={animate} />
      <Cloud at={[6.4, 1.2, -3.2]} s={1.3} speed={0.1} animate={animate} />
      <Cloud at={[-3.2, -2.4, 1.6]} s={1.1} speed={0.08} animate={animate} />
      <OrbitControls makeDefault enablePan={false} enableZoom={false} enableDamping minPolarAngle={0.7} maxPolarAngle={1.25} minAzimuthAngle={-0.5} maxAzimuthAngle={0.5} rotateSpeed={0.5} />
    </>
  )
}

export default function IslandWorld3D({ spots, selected, onSelect, animate, onFail }: IslandWorld3DProps) {
  const tags: Tags = useRef({})
  return (
    <div className="sk-i3">
      <Canvas
        dpr={[1, 2]}
        frameloop={animate ? 'always' : 'demand'}
        camera={{ position: [0, 6, 10.8], fov: 38, near: 0.1, far: 80 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onFail() })}
      >
        <Scene spots={spots} selected={selected} onSelect={onSelect} animate={animate} tags={tags} />
      </Canvas>
      <div className="sk-i3-tags" aria-hidden>
        {spots.map((sp) => (
          <button key={sp.id} type="button" tabIndex={-1} ref={(el) => { tags.current[sp.id] = el }} className={`sk-i3-tag ${selected === sp.id ? 'is-selected' : ''}`} onClick={() => onSelect(sp.id)}>
            <span>{sp.name}</span><b>{sp.count}</b>
          </button>
        ))}
      </div>
    </div>
  )
}
