import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Vector3 } from 'three'
import { OrbitControls, Sparkles } from '@react-three/drei'
import { CloudPuff, AnimContext, Bridges, CastleIsland, FarIslands, GlowPath, Island } from './scenery'
import { Portal } from './Portal'
import { layoutWorld, type PortalSpec, type WorldSectionInput } from './layout'

export interface World3DProps {
  sections: WorldSectionInput[]
  selectedId: string
  recommendedId: string | undefined
  animate: boolean
  /** Touch devices keep native scrolling (no orbit drag); portals stay tappable. */
  allowOrbit: boolean
  labelFor: (unitId: string) => string
  onSelect: (unitId: string) => void
  onFail: () => void
}

/**
 * The procedural 3D learning world (three.js through React Three Fiber, helpers from drei). No model files: every island, tree,
 * castle, bridge, waterfall, cloud and portal is built from primitive geometry. Rendering pauses while the scene is off screen or the
 * tab is hidden, and runs on demand (one still frame per change) when the learner prefers reduced motion.
 */
/** Moves the HTML pins (accessible buttons and labels) onto the screen position of their 3D portals every rendered frame. */
function Projector({ portals, pins }: { portals: PortalSpec[]; pins: React.MutableRefObject<Record<string, HTMLElement | null>> }) {
  const v = useMemo(() => new Vector3(), [])
  useFrame((st) => {
    for (const p of portals) {
      const el = pins.current[p.unitId]
      if (!el) continue
      v.set(...p.position).project(st.camera)
      const hidden = v.z > 1 || Math.abs(v.x) > 1.15 || Math.abs(v.y) > 1.15
      el.style.transform = `translate(${((v.x + 1) / 2) * st.size.width}px, ${((1 - v.y) / 2) * st.size.height}px) translate(-50%, -50%)`
      el.style.visibility = hidden ? 'hidden' : 'visible'
    }
  })
  return null
}

/** Pulls the camera back on narrow (portrait) viewports so every island stays in frame. */
function FitCamera({ base, target }: { base: [number, number, number]; target: [number, number, number] }) {
  const size = useThree((st) => st.size)
  const camera = useThree((st) => st.camera)
  const invalidate = useThree((st) => st.invalidate)
  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height)
    const k = Math.max(1, (16 / 9) / aspect) * 0.95
    camera.position.set(base[0], base[1] * (0.9 + k * 0.1), base[2] * k)
    camera.lookAt(...target)
    camera.updateProjectionMatrix()
    invalidate()
  }, [size.width, size.height, camera, base, target, invalidate])
  return null
}

export default function World3D({ sections, selectedId, recommendedId, animate, allowOrbit, labelFor, onSelect, onFail }: World3DProps) {
  const layout = useMemo(() => layoutWorld(sections), [sections])
  const [hovered, setHovered] = useState<string | null>(null)
  const [visible, setVisible] = useState(true)
  const host = useRef<HTMLDivElement>(null)
  const pins = useRef<Record<string, HTMLElement | null>>({})

  useEffect(() => {
    const el = host.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.01 })
    io.observe(el)
    const onVis = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVis)
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', onVis) }
  }, [])

  const { camera, castle, width } = layout
  return (
    <div ref={host} className="w3d-host">
      <Canvas
        shadows="percentage"
        dpr={[1, 1.5]}
        frameloop={!visible ? 'never' : animate ? 'always' : 'demand'}
        camera={{ position: camera.position, fov: 40, near: 0.1, far: 120 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onFail() })}
      >
        <AnimContext.Provider value={animate}>
          <Projector portals={layout.portals} pins={pins} />
          <FitCamera base={camera.position} target={camera.target} />
          <fog attach="fog" args={['#cfeafd', 24, 70]} />
          <hemisphereLight args={['#bfe6fb', '#f7e9d0', 1.1]} />
          <ambientLight intensity={0.35} />
          <directionalLight
            position={[10, 16, 9]}
            intensity={2.4}
            color="#fff1d0"
            castShadow
            shadow-mapSize={[1024, 1024]}
            shadow-camera-left={-width * 0.7}
            shadow-camera-right={width * 0.7}
            shadow-camera-top={14}
            shadow-camera-bottom={-14}
            shadow-camera-near={1}
            shadow-camera-far={60}
          />

          {layout.islands.map((isl) => <Island key={isl.sectionId} spec={isl} />)}
          <Bridges islands={layout.islands} />
          <CastleIsland center={castle.center} radius={castle.radius} />
          <FarIslands width={width} />
          <GlowPath points={layout.path} />

          {layout.portals.map((p) => (
            <Portal
              key={p.unitId}
              spec={p}
              selected={p.unitId === selectedId}
              recommended={p.unitId === recommendedId}
              hovered={p.unitId === hovered}
              onHover={setHovered}
              onSelect={onSelect}
            />
          ))}

          {[
            [-width * 0.55, 7, -4, 1.4, 0.12], [width * 0.45, 8.5, -8, 1.8, 0.09], [-width * 0.2, 9.5, -12, 1.6, 0.1],
            [width * 0.65, 3, -3, 1.2, 0.14], [-width * 0.7, 2, -2, 1.3, 0.11], [-width * 0.3, -4.2, 3, 1.2, 0.1], [width * 0.3, -4, 3, 1.3, 0.07], [width * 0.05, -3.6, 5, 1.1, 0.08],
          ].map(([x, y, z, s, sp], i) => <CloudPuff key={i} position={[x, y, z]} scale={s} speed={sp} range={2 + (i % 3)} />)}

          <Sparkles count={70} scale={[width * 1.1, 9, 16]} position={[0, 3, -2]} size={5} speed={animate ? 0.4 : 0} color="#8fd0e0" opacity={0.9} />
          <Sparkles count={30} scale={[width * 0.8, 6, 10]} position={[0, 2, 1]} size={3} speed={animate ? 0.25 : 0} color="#c4baf6" />

          {allowOrbit && (
            <OrbitControls
              target={camera.target}
              enablePan={false}
              enableZoom={false}
              enableDamping
              dampingFactor={0.08}
              rotateSpeed={0.5}
              minPolarAngle={1.05}
              maxPolarAngle={1.5}
              minAzimuthAngle={-0.55}
              maxAzimuthAngle={0.55}
            />
          )}
        </AnimContext.Provider>
      </Canvas>
      <div className="w3d-overlay">
        {layout.portals.map((p) => {
          const selected = p.unitId === selectedId
          const hot = selected || p.unitId === hovered || p.unitId === recommendedId
          return (
            <div key={p.unitId} className="w3d-pin" ref={(el) => { pins.current[p.unitId] = el }}>
              <button
                type="button"
                className={`w3d-hit ${selected ? 'is-selected' : ''}`}
                aria-label={labelFor(p.unitId)}
                aria-pressed={selected}
                onClick={() => onSelect(p.unitId)}
                onPointerEnter={() => setHovered(p.unitId)}
                onPointerLeave={() => setHovered(null)}
                onFocus={() => setHovered(p.unitId)}
                onBlur={() => setHovered(null)}
              />
              {hot && <span className={`w3d-label ${selected ? 'is-selected' : ''}`} aria-hidden>{p.title}</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
