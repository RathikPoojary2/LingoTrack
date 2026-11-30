import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'

/** Optional sound effects, synthesised with the Web Audio API (no audio files to download). Off by default. */
export type Sfx = 'correct' | 'wrong' | 'tap' | 'complete' | 'xp'

const KEY = 'lingotrack.sound'

function readEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on'
  } catch {
    return false
  }
}

interface SoundApi {
  enabled: boolean
  toggle: () => void
  play: (sfx: Sfx) => void
}

const SoundContext = createContext<SoundApi>({ enabled: false, toggle: () => {}, play: () => {} })

const NOTES: Record<Sfx, { f: number; d: number; t?: OscillatorType; at?: number }[]> = {
  tap: [{ f: 520, d: 0.06, t: 'triangle' }],
  correct: [
    { f: 660, d: 0.1, t: 'triangle' },
    { f: 880, d: 0.16, t: 'triangle', at: 0.09 },
  ],
  wrong: [
    { f: 220, d: 0.16, t: 'sawtooth' },
    { f: 165, d: 0.22, t: 'sawtooth', at: 0.12 },
  ],
  xp: [
    { f: 784, d: 0.08, t: 'square' },
    { f: 988, d: 0.08, t: 'square', at: 0.07 },
    { f: 1319, d: 0.14, t: 'square', at: 0.14 },
  ],
  complete: [
    { f: 523, d: 0.14, t: 'triangle' },
    { f: 659, d: 0.14, t: 'triangle', at: 0.13 },
    { f: 784, d: 0.14, t: 'triangle', at: 0.26 },
    { f: 1047, d: 0.34, t: 'triangle', at: 0.39 },
  ],
}

export function SoundProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(readEnabled)
  const ctxRef = useRef<AudioContext | null>(null)

  const play = useCallback(
    (sfx: Sfx) => {
      if (!enabled) return
      try {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (!AC) return
        ctxRef.current ??= new AC()
        const ctx = ctxRef.current
        if (ctx.state === 'suspended') void ctx.resume()
        const now = ctx.currentTime
        for (const n of NOTES[sfx]) {
          const osc = ctx.createOscillator()
          const gain = ctx.createGain()
          osc.type = n.t ?? 'sine'
          osc.frequency.value = n.f
          const start = now + (n.at ?? 0)
          gain.gain.setValueAtTime(0.0001, start)
          gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02)
          gain.gain.exponentialRampToValueAtTime(0.0001, start + n.d)
          osc.connect(gain).connect(ctx.destination)
          osc.start(start)
          osc.stop(start + n.d + 0.02)
        }
      } catch {
        /* sound is a nicety; never break the lesson */
      }
    },
    [enabled],
  )

  const toggle = useCallback(() => {
    setEnabled((prev) => {
      const next = !prev
      try {
        localStorage.setItem(KEY, next ? 'on' : 'off')
      } catch {
        /* storage unavailable */
      }
      return next
    })
  }, [])

  const value = useMemo(() => ({ enabled, toggle, play }), [enabled, toggle, play])
  return <SoundContext.Provider value={value}>{children}</SoundContext.Provider>
}

export const useSound = () => useContext(SoundContext)
