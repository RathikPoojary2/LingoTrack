import { useEffect, useState } from 'react'

/**
 * Decides whether real-time 3D should run at all. Everything 3D in LingoTrack is optional decoration with an SVG fallback, so
 * the answer only changes how a showcase looks, never what the learner can do.
 */
export type Renderer = 'webgl' | 'svg'

export function webglAvailable(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  if (typeof (window as unknown as { WebGLRenderingContext?: unknown }).WebGLRenderingContext === 'undefined') return false
  try {
    const canvas = document.createElement('canvas')
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'))
  } catch {
    return false
  }
}

/** Low-end signals: data saver, very little memory or very few cores. Those devices get the lightweight SVG art instead. */
export function limitedDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  const n = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }
  return !!n.connection?.saveData || (n.deviceMemory !== undefined && n.deviceMemory <= 2) || (n.hardwareConcurrency !== undefined && n.hardwareConcurrency <= 2)
}

export function chooseRenderer(): Renderer {
  return webglAvailable() && !limitedDevice() ? 'webgl' : 'svg'
}

/** Reads the renderer after mount so the first paint always starts with the cheap fallback. */
export function useRenderer(): Renderer {
  const [r, setR] = useState<Renderer>('svg')
  useEffect(() => { setR(chooseRenderer()) }, [])
  return r
}
