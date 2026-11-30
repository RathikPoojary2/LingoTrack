import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Sparkles } from '@react-three/drei'
import { Vector3 } from 'three'
import { AnimContext, Bridges, Castle, CloudPuff, FarIslands, Island, Tree } from './scenery'
import { ISLAND_RADIUS, TOP, type IslandSpec } from './layout'

/**
 * The admin portal's kingdom: one floating island per REAL course (a castle on each), bridges between them, clouds, waterfalls and
 * sparkles, all procedural. A course that is not published is covered by a cloud, so the picture reflects publication status.
 * `pins` (DOM) are projected onto the islands by the caller through `onProject`, keeping labels real, readable and clickable.
 */
export interface KingdomCourse {
  id: string
  published: boolean
}

export interface Kingdom3DProps {
  courses: KingdomCourse[]
  animate: boolean
  onFail: () => void
  /** Called every rendered frame with each island's screen position in CSS pixels (to place real HTML labels). */
  onProject: (positions: Record<string, { x: number; y: number; visible: boolean }>) => void
}

const SPACING = 9.2

function layout(courses: KingdomCourse[]) {
  const n = Math.max(1, courses.length)
  return courses.map((c, i): IslandSpec & { id: string; published: boolean } => ({
    id: c.id,
    published: c.published,
    index: i,
    sectionId: c.id,
    slug: 'course',
    title: '',
    kind: 'portal',
    center: [(i - (n - 1) / 2) * SPACING, [0, 1.4, -0.4, 1.0, 0.3, 1.2][i % 6], [0, -1.5, 0.8, -1, 0.5, -1.2][i % 6]],
    radius: ISLAND_RADIUS - 0.4,
  }))
}

function Projector({ islands, onProject }: { islands: ReturnType<typeof layout>; onProject: Kingdom3DProps['onProject'] }) {
  const v = useMemo(() => new Vector3(), [])
  useFrame((st) => {
    const out: Record<string, { x: number; y: number; visible: boolean }> = {}
    for (const isl of islands) {
      v.set(isl.center[0], isl.center[1] + 4.6, isl.center[2]).project(st.camera)
      out[isl.id] = { x: ((v.x + 1) / 2) * st.size.width, y: ((1 - v.y) / 2) * st.size.height, visible: v.z < 1 && Math.abs(v.x) < 1.1 }
    }
    onProject(out)
  })
  return null
}

function Rig({ width, animate }: { width: number; animate: boolean }) {
  const { camera, size } = useThree()
  useFrame((s) => {
    const aspect = size.width / Math.max(1, size.height)
    const dist = Math.max(15, (width / 2 + 5) / (Math.tan((38 * Math.PI) / 360) * aspect))
    camera.position.set(Math.sin(s.clock.elapsedTime * 0.2) * (animate ? 0.7 : 0), 7.5, dist)
    camera.lookAt(0, 4.6, -1.5)
  })
  return null
}

export default function Kingdom3D({ courses, animate, onFail, onProject }: Kingdom3DProps) {
  const islands = useMemo(() => layout(courses), [courses])
  const width = Math.max(1, courses.length) * SPACING
  const [visible, setVisible] = useState(true)
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = host.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.01 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={host} className="kd-canvas">
      <Canvas
        shadows="percentage"
        dpr={[1, 1.5]}
        frameloop={!visible ? 'never' : animate ? 'always' : 'demand'}
        camera={{ position: [0, 6.5, 24], fov: 38, near: 0.1, far: 140 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onFail() })}
      >
        <AnimContext.Provider value={animate}>
          <fog attach="fog" args={['#bfe3fb', 30, 90]} />
          <hemisphereLight args={['#cfeaff', '#ffe9c4', 1.1]} />
          <ambientLight intensity={0.3} />
          <directionalLight position={[10, 16, 10]} intensity={2.3} color="#ffe6b8" castShadow shadow-mapSize={[1024, 1024]}
            shadow-camera-left={-width * 0.7} shadow-camera-right={width * 0.7} shadow-camera-top={14} shadow-camera-bottom={-12}
            shadow-camera-near={1} shadow-camera-far={70} />
          <Rig width={width} animate={animate} />
          <Projector islands={islands} onProject={onProject} />
          {islands.map((isl) => (
            <Island key={isl.id} spec={isl}>
              <Castle position={[0, TOP, -0.6]} scale={0.8} />
              <Tree position={[-2.6, TOP, 1.2]} scale={0.9} />
              <Tree position={[2.7, TOP, 1.0]} scale={0.8} color="#52c28c" />
              {!isl.published && <CloudPuff position={[0, 2.6, 0.8]} scale={2.2} speed={0.15} range={0.6} />}
            </Island>
          ))}
          <Bridges islands={islands} />
          <FarIslands width={width} />
          <CloudPuff position={[-width * 0.6, 8, -5]} scale={1.8} speed={0.1} range={2} />
          <CloudPuff position={[width * 0.55, 9, -8]} scale={2} speed={0.08} range={3} />
          <CloudPuff position={[0, -4, 3]} scale={2.6} speed={0.07} range={2} />
          <CloudPuff position={[-width * 0.3, -3.6, 4]} scale={2} speed={0.09} range={2} />
          <CloudPuff position={[width * 0.35, -3.8, 3]} scale={2.2} speed={0.06} range={2} />
          <Sparkles count={70} scale={[width * 1.1, 9, 14]} position={[0, 3, -1]} size={5} speed={animate ? 0.4 : 0} color="#8fd0e0" opacity={0.9} />
        </AnimContext.Provider>
      </Canvas>
    </div>
  )
}
