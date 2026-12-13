import { createContext, useContext, useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import type { GravityBodyOptions, GravityPhase } from './gravityConfig'
import type { UseGravityPhysicsReturn } from './useGravityPhysics'

interface GravityContextValue {
  phase: GravityPhase
  registerObject: UseGravityPhysicsReturn['registerObject']
  unregisterObject: UseGravityPhysicsReturn['unregisterObject']
}

const GravityContext = createContext<GravityContextValue | null>(null)

export function GravityProvider({
  physics,
  children,
}: {
  physics: Pick<UseGravityPhysicsReturn, 'phase' | 'registerObject' | 'unregisterObject'>
  children: ReactNode
}) {
  return (
    <GravityContext.Provider
      value={{
        phase: physics.phase,
        registerObject: physics.registerObject,
        unregisterObject: physics.unregisterObject,
      }}
    >
      {children}
    </GravityContext.Provider>
  )
}

export interface GravityObjectProps {
  id: string
  children: ReactNode
  physics?: GravityBodyOptions
  className?: string
  wrapperClassName?: string
  baseRotationDeg?: number
  /** When true, simple taps (< 6px drag) still trigger inner click handlers while gravity is active. */
  allowTap?: boolean
  disabled?: boolean
}

export function GravityObject({
  id,
  children,
  physics,
  className = '',
  wrapperClassName = '',
  baseRotationDeg = 0,
  allowTap = false,
  disabled = false,
}: GravityObjectProps) {
  const ctx = useContext(GravityContext)
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const elementRef = useRef<HTMLDivElement | null>(null)
  const physicsRef = useRef<GravityBodyOptions | undefined>(physics)
  physicsRef.current = { ...physics, baseRotationDeg }
  const downPos = useRef<{ x: number; y: number } | null>(null)
  const dragged = useRef(false)

  useEffect(() => {
    if (disabled || !ctx) return
    const el = elementRef.current
    const wrapper = wrapperRef.current
    if (!el || !wrapper) return

    ctx.registerObject(id, el, wrapper, physicsRef.current)
    return () => {
      ctx.unregisterObject(id)
    }
  }, [ctx, disabled, id])

  const phase = ctx?.phase ?? 'idle'

  const handlePointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    downPos.current = { x: e.clientX, y: e.clientY }
    dragged.current = false
  }

  const handlePointerMoveCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!downPos.current) return
    if (Math.hypot(e.clientX - downPos.current.x, e.clientY - downPos.current.y) > 6) {
      dragged.current = true
    }
  }

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (phase !== 'idle' && (!allowTap || dragged.current)) {
      e.preventDefault()
      e.stopPropagation()
    }
    dragged.current = false
  }

  const idleStyle = phase === 'idle' ? ({ '--g-rot': `${baseRotationDeg}deg` } as CSSProperties) : undefined

  return (
    <div ref={wrapperRef} className={`g-wrap ${wrapperClassName}`.trim()}>
      <div
        ref={elementRef}
        data-gravity-id={id}
        onPointerDownCapture={handlePointerDownCapture}
        onPointerMoveCapture={handlePointerMoveCapture}
        onClickCapture={handleClickCapture}
        style={idleStyle}
        className={`g-item ${className}`.trim()}
      >
        {children}
      </div>
    </div>
  )
}
