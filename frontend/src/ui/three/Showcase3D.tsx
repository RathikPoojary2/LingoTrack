import { Component, lazy, Suspense, useState, type ReactNode } from 'react'
import { Mascot } from '../Mascot'
import { useReducedMotion } from '../primitives'
import { useRenderer } from './graphics'

const Scene3D = lazy(() => import('./scenes3d'))

/** Flat SVG stand-in for the 3D crystal: used while the 3D chunk loads, without WebGL, on limited devices and if rendering fails. */
export function GemArt({ color = '#7560d9' }: { color?: string }) {
  return (
    <svg viewBox="0 0 120 150" className="showcase-art" aria-hidden focusable="false">
      <ellipse cx="60" cy="140" rx="30" ry="6" fill="#29264f" opacity="0.18" />
      <g stroke="#29264f" strokeWidth="3" strokeLinejoin="round">
        <path d="M60 8 L98 62 L60 132 L22 62Z" fill={color} />
        <path d="M60 8 L98 62 L60 70Z" fill="#fff" opacity="0.35" stroke="none" />
        <path d="M22 62 L60 70 L60 132Z" fill="#29264f" opacity="0.18" stroke="none" />
        <path d="M22 62 H98 M60 8 V132" fill="none" opacity="0.5" />
      </g>
      <path className="twinkle" d="M104 24 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3z" fill="#8fd0e0" stroke="#29264f" strokeWidth="1.5" />
    </svg>
  )
}

export class Guard extends Component<{ fallback: ReactNode; children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onError() }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

/**
 * A selected piece of real-time 3D (three.js geometry, lit and animated every frame) with a graceful SVG fallback.
 * `data-renderer` says which one is actually on screen ("webgl" means the 3D canvas is being used), so nothing flat is ever
 * presented as 3D. Reduced motion renders a still 3D frame (no spin, no float, drawn on demand).
 */
export function Showcase3D({ kind, color = '#7560d9', label, className = '' }: { kind: 'gem' | 'lumo'; color?: string; label: string; className?: string }) {
  const renderer = useRenderer()
  const reduce = useReducedMotion()
  const [failed, setFailed] = useState(false)
  const fallback = kind === 'gem' ? <GemArt color={color} /> : <Mascot mood="idle" size={150} />
  const use3d = renderer === 'webgl' && !failed
  return (
    <div className={`showcase ${className}`} role="img" aria-label={label} data-renderer={use3d ? 'webgl' : 'svg'}>
      {use3d ? (
        <Guard fallback={fallback} onError={() => setFailed(true)}>
          <Suspense fallback={fallback}>
            <Scene3D kind={kind} color={color} animate={!reduce} onFail={() => setFailed(true)} />
          </Suspense>
        </Guard>
      ) : (
        fallback
      )}
    </div>
  )
}
