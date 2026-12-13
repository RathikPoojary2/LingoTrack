import { useCallback, useEffect, useRef, useState } from 'react'
import type MatterTypes from 'matter-js'
import {
  DEFAULT_PHYSICS_CONFIG,
  type GravityBodyOptions,
  type GravityMode,
  type GravityPhase,
  type PhysicsEngineConfig,
  prefersReducedMotion,
} from './gravityConfig'

type MatterModule = typeof MatterTypes

let matterLoader: Promise<MatterModule> | null = null
function loadMatter(): Promise<MatterModule> {
  if (!matterLoader) {
    matterLoader = import('matter-js').then((mod) => (mod.default ?? mod) as MatterModule)
  }
  return matterLoader
}

interface RegisteredEntry {
  id: string
  element: HTMLElement
  wrapper: HTMLElement
  options: GravityBodyOptions
}

interface ActivePhysicsItem {
  id: string
  element: HTMLElement
  wrapper: HTMLElement
  body: MatterTypes.Body
  originLeft: number
  originTop: number
  originAngle: number
  width: number
  height: number
}

interface DragState {
  pointerId: number
  constraint: MatterTypes.Constraint
  body: MatterTypes.Body
  element: HTMLElement
  lastX: number
  lastY: number
  lastTime: number
  vx: number
  vy: number
}

export interface UseGravityPhysicsReturn {
  phase: GravityPhase
  mode: GravityMode
  reducedMotion: boolean
  activeObjectCount: number
  physicsLayoutActive: boolean
  stageRef: React.RefObject<HTMLElement | null>
  obstacleRef: React.RefObject<HTMLDivElement | null>
  registerObject: (id: string, element: HTMLElement, wrapper: HTMLElement, options?: GravityBodyOptions) => void
  unregisterObject: (id: string) => void
  activateGravity: () => Promise<void>
  setGravityMode: (nextMode: GravityMode) => void
  toggleReverseGravity: () => void
  cycleGravityMode: () => GravityMode
  resetGravity: () => void
}

function normalizeAngleRad(angle: number): number {
  const twoPi = Math.PI * 2
  let normalized = angle % twoPi
  if (normalized > Math.PI) normalized -= twoPi
  if (normalized < -Math.PI) normalized += twoPi
  return normalized
}

function clearElementInlineStyles(el: HTMLElement, wrapper: HTMLElement): void {
  el.style.position = ''
  el.style.left = ''
  el.style.top = ''
  el.style.width = ''
  el.style.height = ''
  el.style.margin = ''
  el.style.zIndex = ''
  el.style.transform = ''
  el.style.transformOrigin = ''
  el.style.willChange = ''
  el.style.transition = ''
  el.style.cursor = ''
  el.style.touchAction = ''
  el.style.opacity = ''

  wrapper.style.width = ''
  wrapper.style.height = ''
}

export function useGravityPhysics(customConfig?: Partial<PhysicsEngineConfig>): UseGravityPhysicsReturn {
  const config: PhysicsEngineConfig = { ...DEFAULT_PHYSICS_CONFIG, ...customConfig }

  const [phase, setPhase] = useState<GravityPhase>('idle')
  const [mode, setMode] = useState<GravityMode>('normal')
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => prefersReducedMotion())
  const [activeObjectCount, setActiveObjectCount] = useState<number>(0)
  const [physicsLayoutActive, setPhysicsLayoutActive] = useState<boolean>(false)

  const stageRef = useRef<HTMLElement | null>(null)
  const obstacleRef = useRef<HTMLDivElement | null>(null)
  const registryRef = useRef<Map<string, RegisteredEntry>>(new Map())
  const matterRef = useRef<MatterModule | null>(null)
  const engineRef = useRef<MatterTypes.Engine | null>(null)
  const activeItemsRef = useRef<ActivePhysicsItem[]>([])
  const staticBodiesRef = useRef<MatterTypes.Body[]>([])
  const rafRef = useRef<number | null>(null)
  const resetTimerRef = useRef<number | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const capturedStageRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 })
  const inViewRef = useRef<boolean>(true)
  const mountedRef = useRef<boolean>(true)
  const activatingRef = useRef<boolean>(false)

  const phaseRef = useRef<GravityPhase>(phase)
  const modeRef = useRef<GravityMode>(mode)
  const reducedMotionRef = useRef<boolean>(reducedMotion)

  phaseRef.current = phase
  modeRef.current = mode
  reducedMotionRef.current = reducedMotion

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Preload matter-js quietly after initial paint so first double-click transitions instantaneously
  useEffect(() => {
    if (typeof window === 'undefined') return
    const timer = window.setTimeout(() => {
      void loadMatter().then((m) => {
        if (mountedRef.current) matterRef.current = m
      })
    }, 600)
    return () => window.clearTimeout(timer)
  }, [])

  // Listen to prefers-reduced-motion changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // Pause simulation stepping when hero scrolls outside the viewport
  useEffect(() => {
    const stage = stageRef.current
    if (!stage || typeof IntersectionObserver === 'undefined') return
    const obs = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (entry) inViewRef.current = entry.isIntersecting
      },
      { threshold: 0.02 },
    )
    obs.observe(stage)
    return () => obs.disconnect()
  }, [])

  const registerObject = useCallback(
    (id: string, element: HTMLElement, wrapper: HTMLElement, options: GravityBodyOptions = {}) => {
      registryRef.current.set(id, { id, element, wrapper, options })
    },
    [],
  )

  const unregisterObject = useCallback((id: string) => {
    registryRef.current.delete(id)
  }, [])

  const applyEnginePhysics = useCallback(
    (targetMode: GravityMode) => {
      const engine = engineRef.current
      const Matter = matterRef.current
      if (!engine || !Matter) return

      const motionScale = reducedMotionRef.current ? config.reducedMotionScale : 1
      const g = config.baseGravityY * config.defaultIntensity * motionScale

      if (targetMode === 'zero') {
        engine.gravity.x = 0
        engine.gravity.y = 0
        for (const item of activeItemsRef.current) {
          item.body.frictionAir = config.zeroGravityFrictionAir
          const speed = Math.hypot(item.body.velocity.x, item.body.velocity.y)
          if (speed < 1.2) {
            Matter.Body.setVelocity(item.body, {
              x: ((Math.random() - 0.5) * 1.5) * motionScale,
              y: (-0.7 - Math.random() * 0.95) * motionScale,
            })
            Matter.Body.setAngularVelocity(item.body, (Math.random() - 0.5) * 0.025 * motionScale)
          }
        }
      } else {
        engine.gravity.x = 0
        engine.gravity.y = targetMode === 'reverse' ? -g : g
        for (const item of activeItemsRef.current) {
          const entry = registryRef.current.get(item.id)
          item.body.frictionAir = entry?.options.frictionAir ?? config.normalFrictionAir
        }
      }
    },
    [config.baseGravityY, config.defaultIntensity, config.normalFrictionAir, config.reducedMotionScale, config.zeroGravityFrictionAir],
  )

  const createStaticColliders = useCallback(
    (Matter: MatterModule, stageRect: DOMRect): MatterTypes.Body[] => {
      const vw = stageRect.width
      const vh = stageRect.height
      const t = config.wallThickness
      const wallOpts: MatterTypes.IBodyDefinition = {
        isStatic: true,
        restitution: config.wallRestitution,
        friction: 0.4,
        label: 'hero-wall',
      }

      const bodies: MatterTypes.Body[] = [
        Matter.Bodies.rectangle(vw / 2, -t / 2, vw + t * 2, t, wallOpts),
        Matter.Bodies.rectangle(vw / 2, vh - 2 + t / 2, vw + t * 2, t, wallOpts),
        Matter.Bodies.rectangle(-t / 2, vh / 2, t, vh + t * 2, wallOpts),
        Matter.Bodies.rectangle(vw + t / 2, vh / 2, t, vh + t * 2, wallOpts),
      ]

      // Confine physics objects inside the greeting sky area without overlapping headline/CTAs
      const obstacle = obstacleRef.current
      if (obstacle) {
        const obRect = obstacle.getBoundingClientRect()
        if (obRect.width > 0 && obRect.height > 0) {
          const obRight = obRect.right - stageRect.left
          const obBottom = obRect.bottom - stageRect.top
          const isSideBySide = obRight < vw * 0.56

          if (isSideBySide) {
            const wallRight = obRight + 8
            const wallWidth = Math.max(wallRight + t, t)
            bodies.push(
              Matter.Bodies.rectangle(wallRight - wallWidth / 2, vh / 2, wallWidth, vh + t, {
                isStatic: true,
                restitution: 0.45,
                friction: 0.4,
                label: 'hero-editorial-collider',
              }),
            )
          } else {
            const topBarrierH = Math.max(obBottom + 8 + t, t)
            bodies.push(
              Matter.Bodies.rectangle(vw / 2, obBottom + 8 - topBarrierH / 2, vw + t * 2, topBarrierH, {
                isStatic: true,
                restitution: 0.45,
                friction: 0.4,
                label: 'hero-editorial-collider',
              }),
            )
          }
        }
      }

      return bodies
    },
    [config.wallRestitution, config.wallThickness],
  )

  const destroySimulation = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }

    const Matter = matterRef.current
    if (dragRef.current && engineRef.current && Matter) {
      Matter.World.remove(engineRef.current.world, dragRef.current.constraint)
      dragRef.current = null
    }

    if (engineRef.current && Matter) {
      Matter.World.clear(engineRef.current.world, false)
      Matter.Engine.clear(engineRef.current)
      engineRef.current = null
    }

    staticBodiesRef.current = []
  }, [])

  const activateGravity = useCallback(async () => {
    if (phaseRef.current === 'resetting' || activatingRef.current) return

    if (phaseRef.current === 'active') {
      setMode('normal')
      modeRef.current = 'normal'
      applyEnginePhysics('normal')
      return
    }

    const stage = stageRef.current
    if (!stage || typeof window === 'undefined') return

    let Matter = matterRef.current
    if (!Matter) {
      activatingRef.current = true
      try {
        Matter = await loadMatter()
        matterRef.current = Matter
      } finally {
        activatingRef.current = false
      }
    }

    if (!mountedRef.current || phaseRef.current !== 'idle' || !stageRef.current) return

    // Phase 1: READ all DOM bounding boxes synchronously before modifying layout
    const stageRect = stageRef.current.getBoundingClientRect()
    const vw = stageRect.width
    const vh = stageRect.height
    if (vw <= 0 || vh <= 0) return
    capturedStageRef.current = { width: vw, height: vh }

    const snapshots: Array<{
      entry: RegisteredEntry
      w: number
      h: number
      cx: number
      cy: number
      left: number
      top: number
      angle: number
    }> = []

    for (const entry of registryRef.current.values()) {
      const rect = entry.element.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        const w = entry.element.offsetWidth || rect.width
        const h = entry.element.offsetHeight || rect.height
        const cx = rect.left - stageRect.left + rect.width / 2
        const cy = rect.top - stageRect.top + rect.height / 2
        const angle = ((entry.options.baseRotationDeg ?? 0) * Math.PI) / 180
        snapshots.push({
          entry,
          w,
          h,
          cx,
          cy,
          left: cx - w / 2,
          top: cy - h / 2,
          angle,
        })
      }
    }

    if (snapshots.length === 0) return

    stage.classList.add('is-physics')

    const engine = Matter.Engine.create({
      enableSleeping: false,
      positionIterations: 8,
      velocityIterations: 6,
    })
    engineRef.current = engine

    const statics = createStaticColliders(Matter, stageRect)
    staticBodiesRef.current = statics
    Matter.Composite.add(engine.world, statics)

    const motionScale = reducedMotionRef.current ? config.reducedMotionScale : 1
    const activeItems: ActivePhysicsItem[] = []

    // Phase 2: WRITE wrapper locks & exact hero-relative coordinates (zero teleportation or flicker)
    for (const snap of snapshots) {
      const { entry, w, h, cx, cy, left, top, angle } = snap
      const { element, wrapper, options, id } = entry

      wrapper.style.width = `${w}px`
      wrapper.style.height = `${h}px`

      element.style.position = 'absolute'
      element.style.left = '0px'
      element.style.top = '0px'
      element.style.width = `${w}px`
      element.style.height = `${h}px`
      element.style.margin = '0px'
      element.style.zIndex = '20'
      element.style.transformOrigin = 'center center'
      element.style.willChange = 'transform'
      element.style.transition = 'none'
      element.style.cursor = 'grab'
      element.style.touchAction = 'none'
      element.style.transform = `translate3d(${left}px, ${top}px, 0) rotate(${angle}rad)`

      const clampedX = Math.min(Math.max(w / 2 + 6, cx), Math.max(w / 2 + 6, vw - w / 2 - 6))
      const clampedY = Math.min(Math.max(h / 2 + 6, cy), Math.max(h / 2 + 6, vh - h / 2 - 6))

      const bodyOptions: MatterTypes.IChamferableBodyDefinition = {
        restitution: options.restitution ?? 0.58,
        friction: options.friction ?? 0.28,
        frictionAir: options.frictionAir ?? config.normalFrictionAir,
        density: options.density ?? 0.0012,
        angle,
        label: id,
      }

      let body: MatterTypes.Body
      if (options.shape === 'circle') {
        const radius = Math.max(w, h) / 2
        body = Matter.Bodies.circle(clampedX, clampedY, radius, bodyOptions)
      } else {
        const maxChamfer = Math.max(0, Math.min(w, h) / 2 - 1)
        const chamferRadius = Math.min(options.chamferRadius ?? 10, maxChamfer)
        if (chamferRadius >= 2) {
          bodyOptions.chamfer = { radius: chamferRadius }
        }
        body = Matter.Bodies.rectangle(clampedX, clampedY, w, h, bodyOptions)
      }

      const kick = options.initialKick ?? {
        x: 0,
        y: 0.18 * motionScale,
        angular: (Math.random() - 0.5) * 0.012 * motionScale,
      }

      Matter.Body.setVelocity(body, { x: kick.x, y: kick.y })
      Matter.Body.setAngularVelocity(body, kick.angular)
      Matter.Composite.add(engine.world, body)

      activeItems.push({
        id,
        element,
        wrapper,
        body,
        originLeft: left,
        originTop: top,
        originAngle: angle,
        width: w,
        height: h,
      })
    }

    activeItemsRef.current = activeItems
    setActiveObjectCount(activeItems.length)
    setPhysicsLayoutActive(true)
    setMode('normal')
    modeRef.current = 'normal'
    setPhase('active')
    phaseRef.current = 'active'

    applyEnginePhysics('normal')

    let lastTime = performance.now()

    const step = (now: number) => {
      if (phaseRef.current !== 'active' || !engineRef.current || !matterRef.current) return

      if (!document.hidden && inViewRef.current) {
        const dt = Math.min(now - lastTime, 33.33)
        lastTime = now
        matterRef.current.Engine.update(engineRef.current, dt)

        const curRect = stageRef.current?.getBoundingClientRect()
        const boundW = curRect?.width ?? capturedStageRef.current.width
        const boundH = curRect?.height ?? capturedStageRef.current.height

        for (const item of activeItemsRef.current) {
          const { body, element, width, height } = item
          const minX = width / 2 + 2
          const maxX = Math.max(minX, boundW - width / 2 - 2)
          const minY = height / 2 + 2
          const maxY = Math.max(minY, boundH - height / 2 - 4)
          if (
            body.position.x < minX - 1 ||
            body.position.x > maxX + 1 ||
            body.position.y < minY - 1 ||
            body.position.y > maxY + 1
          ) {
            matterRef.current.Body.setPosition(body, {
              x: Math.min(Math.max(body.position.x, minX), maxX),
              y: Math.min(Math.max(body.position.y, minY), maxY),
            })
            matterRef.current.Body.setVelocity(body, {
              x: body.velocity.x * 0.5,
              y: body.velocity.y * 0.5,
            })
          }
          const tx = body.position.x - width / 2
          const ty = body.position.y - height / 2
          element.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) rotate(${body.angle.toFixed(4)}rad)`
        }
      } else {
        lastTime = now
      }

      rafRef.current = requestAnimationFrame(step)
    }

    rafRef.current = requestAnimationFrame(step)
  }, [applyEnginePhysics, config.normalFrictionAir, config.reducedMotionScale, createStaticColliders])

  const setGravityMode = useCallback(
    (nextMode: GravityMode) => {
      setMode(nextMode)
      modeRef.current = nextMode
      if (phaseRef.current === 'active') {
        applyEnginePhysics(nextMode)
      }
    },
    [applyEnginePhysics],
  )

  const toggleReverseGravity = useCallback(() => {
    if (phaseRef.current !== 'active') return
    const next: GravityMode = modeRef.current === 'reverse' ? 'normal' : 'reverse'
    setGravityMode(next)
  }, [setGravityMode])

  const cycleGravityMode = useCallback((): GravityMode => {
    if (phaseRef.current !== 'active') return modeRef.current
    const order: Record<GravityMode, GravityMode> = {
      normal: 'reverse',
      reverse: 'zero',
      zero: 'normal',
    }
    const next = order[modeRef.current]
    setGravityMode(next)
    return next
  }, [setGravityMode])

  const resetGravity = useCallback(() => {
    if (phaseRef.current !== 'active') return

    setPhase('resetting')
    phaseRef.current = 'resetting'

    const items = activeItemsRef.current
    destroySimulation()

    const stage = stageRef.current
    const stageRect = stage?.getBoundingClientRect()
    const stageUnchanged =
      !!stageRect &&
      Math.abs(stageRect.width - capturedStageRef.current.width) <= 4 &&
      Math.abs(stageRect.height - capturedStageRef.current.height) <= 4

    if (stageUnchanged) {
      for (const item of items) {
        const currentTransform = item.element.style.transform
        const match = currentTransform.match(/translate3d\(([-\d.]+)px,\s*([-\d.]+)px,\s*0(?:px)?\)\s*rotate\(([-\d.]+)rad\)/)
        if (match) {
          const tx = parseFloat(match[1])
          const ty = parseFloat(match[2])
          const angle = normalizeAngleRad(parseFloat(match[3]))
          item.element.style.transition = 'none'
          item.element.style.transform = `translate3d(${tx}px, ${ty}px, 0) rotate(${angle}rad)`
        }
        item.element.style.cursor = ''
      }

      void document.body.offsetHeight

      const duration = reducedMotionRef.current ? 240 : config.resetDurationMs
      for (const item of items) {
        item.element.style.transition = `transform ${duration}ms cubic-bezier(0.22, 1, 0.36, 1)`
        item.element.style.transform = `translate3d(${item.originLeft}px, ${item.originTop}px, 0) rotate(${item.originAngle}rad)`
      }

      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current)
      resetTimerRef.current = window.setTimeout(() => {
        stageRef.current?.classList.remove('is-physics')
        for (const item of items) clearElementInlineStyles(item.element, item.wrapper)
        activeItemsRef.current = []
        setActiveObjectCount(0)
        setPhysicsLayoutActive(false)
        setMode('normal')
        modeRef.current = 'normal'
        setPhase('idle')
        phaseRef.current = 'idle'
        resetTimerRef.current = null
      }, duration + 40)
    } else {
      stage?.classList.remove('is-physics')
      setPhysicsLayoutActive(false)
      for (const item of items) {
        clearElementInlineStyles(item.element, item.wrapper)
        item.element.style.opacity = '0'
        item.element.style.transform = 'scale(0.96)'
      }

      void document.body.offsetHeight

      for (const item of items) {
        item.element.style.transition = 'opacity 360ms ease, transform 400ms cubic-bezier(0.22, 1, 0.36, 1)'
        item.element.style.opacity = '1'
        item.element.style.transform = 'scale(1)'
      }

      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current)
      resetTimerRef.current = window.setTimeout(() => {
        for (const item of items) clearElementInlineStyles(item.element, item.wrapper)
        activeItemsRef.current = []
        setActiveObjectCount(0)
        setMode('normal')
        modeRef.current = 'normal'
        setPhase('idle')
        phaseRef.current = 'idle'
        resetTimerRef.current = null
      }, 420)
    }
  }, [config.resetDurationMs, destroySimulation])

  // Pointer-based drag & throw interaction scoped to stageRef
  useEffect(() => {
    const stage = stageRef.current
    const Matter = matterRef.current
    if (!stage || !Matter || phase !== 'active') return

    const handlePointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'active' || !engineRef.current) return
      if (e.pointerType === 'mouse' && e.button !== 0) return

      const stageRect = stage.getBoundingClientRect()
      const x = e.clientX - stageRect.left
      const y = e.clientY - stageRect.top
      const bodies = activeItemsRef.current.map((item) => item.body)
      const hits = Matter.Query.point(bodies, { x, y })

      let hitBody: MatterTypes.Body | undefined = hits[hits.length - 1]
      if (!hitBody && e.target instanceof Element) {
        const targetEl = e.target.closest('[data-gravity-id]')
        const targetId = targetEl?.getAttribute('data-gravity-id')
        if (targetId) {
          hitBody = activeItemsRef.current.find((i) => i.id === targetId)?.body
        }
      }

      if (!hitBody) return

      const hitItem = activeItemsRef.current.find((i) => i.body === hitBody)
      if (!hitItem) return

      e.preventDefault()

      if (dragRef.current && engineRef.current) {
        Matter.World.remove(engineRef.current.world, dragRef.current.constraint)
      }

      const constraint = Matter.Constraint.create({
        pointA: { x, y },
        bodyB: hitBody,
        pointB: {
          x: x - hitBody.position.x,
          y: y - hitBody.position.y,
        },
        stiffness: 0.24,
        damping: 0.14,
        length: 0,
      })

      Matter.Composite.add(engineRef.current.world, constraint)

      hitItem.element.style.cursor = 'grabbing'
      hitItem.element.style.zIndex = '24'

      try {
        stage.setPointerCapture(e.pointerId)
      } catch {
        // Ignore if pointer capture is unavailable
      }

      dragRef.current = {
        pointerId: e.pointerId,
        constraint,
        body: hitBody,
        element: hitItem.element,
        lastX: x,
        lastY: y,
        lastTime: performance.now(),
        vx: 0,
        vy: 0,
      }
    }

    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || drag.pointerId !== e.pointerId) return

      const stageRect = stage.getBoundingClientRect()
      const x = Math.min(stageRect.width - 4, Math.max(4, e.clientX - stageRect.left))
      const y = Math.min(stageRect.height - 4, Math.max(4, e.clientY - stageRect.top))

      drag.constraint.pointA.x = x
      drag.constraint.pointA.y = y

      const now = performance.now()
      const dt = Math.max(now - drag.lastTime, 4)
      const frameScale = 16.67 / dt
      const instantVx = (x - drag.lastX) * frameScale
      const instantVy = (y - drag.lastY) * frameScale

      drag.vx = drag.vx * 0.45 + instantVx * 0.55
      drag.vy = drag.vy * 0.45 + instantVy * 0.55
      drag.lastX = x
      drag.lastY = y
      drag.lastTime = now
    }

    const endDrag = (e: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || drag.pointerId !== e.pointerId) return

      if (engineRef.current) {
        Matter.World.remove(engineRef.current.world, drag.constraint)
      }

      const maxV = config.maxThrowVelocity
      const throwVx = Math.max(-maxV, Math.min(maxV, drag.vx * 0.85))
      const throwVy = Math.max(-maxV, Math.min(maxV, drag.vy * 0.85))

      const currentSpeed = Math.hypot(drag.body.velocity.x, drag.body.velocity.y)
      const flickSpeed = Math.hypot(throwVx, throwVy)
      if (flickSpeed > currentSpeed && flickSpeed > 1.5) {
        Matter.Body.setVelocity(drag.body, { x: throwVx, y: throwVy })
      }

      drag.element.style.cursor = 'grab'
      drag.element.style.zIndex = '20'

      try {
        if (stage.hasPointerCapture(e.pointerId)) {
          stage.releasePointerCapture(e.pointerId)
        }
      } catch {
        // Ignore release errors
      }

      dragRef.current = null
    }

    stage.addEventListener('pointerdown', handlePointerDown)
    stage.addEventListener('pointermove', handlePointerMove)
    stage.addEventListener('pointerup', endDrag)
    stage.addEventListener('pointercancel', endDrag)

    return () => {
      stage.removeEventListener('pointerdown', handlePointerDown)
      stage.removeEventListener('pointermove', handlePointerMove)
      stage.removeEventListener('pointerup', endDrag)
      stage.removeEventListener('pointercancel', endDrag)
    }
  }, [config.maxThrowVelocity, phase])

  // Rebuild hero boundary walls and editorial collider if hero resizes while active
  useEffect(() => {
    const stage = stageRef.current
    const Matter = matterRef.current
    if (!stage || !Matter || phase !== 'active') return

    const handleResize = () => {
      const engine = engineRef.current
      if (!engine || !stageRef.current) return

      const stageRect = stageRef.current.getBoundingClientRect()
      const vw = stageRect.width
      const vh = stageRect.height
      if (vw <= 0 || vh <= 0) return

      if (staticBodiesRef.current.length > 0) {
        Matter.World.remove(engine.world, staticBodiesRef.current)
      }

      const nextStatics = createStaticColliders(Matter, stageRect)
      staticBodiesRef.current = nextStatics
      Matter.Composite.add(engine.world, nextStatics)

      for (const item of activeItemsRef.current) {
        const halfW = Math.min(item.width / 2, vw / 2 - 8)
        const halfH = Math.min(item.height / 2, vh / 2 - 8)
        const minX = Math.max(12, halfW)
        const maxX = Math.max(minX, vw - halfW)
        const minY = Math.max(12, halfH)
        const maxY = Math.max(minY, vh - halfH)

        const clampedX = Math.min(maxX, Math.max(minX, item.body.position.x))
        const clampedY = Math.min(maxY, Math.max(minY, item.body.position.y))

        if (clampedX !== item.body.position.x || clampedY !== item.body.position.y) {
          Matter.Body.setPosition(item.body, { x: clampedX, y: clampedY })
          Matter.Body.setVelocity(item.body, { x: 0, y: 0 })
        }
      }
    }

    window.addEventListener('resize', handleResize)
    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(handleResize)
      ro.observe(stage)
    }
    return () => {
      window.removeEventListener('resize', handleResize)
      ro?.disconnect()
    }
  }, [createStaticColliders, phase])

  // Clean up completely on unmount
  useEffect(() => {
    const stage = stageRef.current
    return () => {
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current)
      stage?.classList.remove('is-physics')
      destroySimulation()
    }
  }, [destroySimulation])

  return {
    phase,
    mode,
    reducedMotion,
    activeObjectCount,
    physicsLayoutActive,
    stageRef,
    obstacleRef,
    registerObject,
    unregisterObject,
    activateGravity,
    setGravityMode,
    toggleReverseGravity,
    cycleGravityMode,
    resetGravity,
  }
}
