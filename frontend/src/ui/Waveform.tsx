import { useEffect, useRef } from 'react'

const BARS = 28

/**
 * Live microphone waveform. Reads an AnalyserNode on a MediaStream and moves bars with transforms only (no React state per
 * frame). When no stream is given (or the stream ends) the bars rest. With reduced motion the bars show a calm static level.
 */
export function Waveform({ stream, active, reduced = false }: { stream: MediaStream | null; active: boolean; reduced?: boolean }) {
  const holder = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const bars = Array.from(holder.current?.children ?? []) as HTMLElement[]
    const rest = () => bars.forEach((b) => (b.style.transform = 'scaleY(0.12)'))
    if (!stream || !active) {
      rest()
      return
    }
    if (reduced) {
      bars.forEach((b, i) => (b.style.transform = `scaleY(${0.25 + ((i * 7) % 5) * 0.08})`))
      return
    }
    let raf = 0
    let ctx: AudioContext | null = null
    try {
      ctx = new AudioContext()
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 128
      ctx.createMediaStreamSource(stream).connect(analyser)
      const data = new Uint8Array(analyser.frequencyBinCount)
      const tick = () => {
        analyser.getByteFrequencyData(data)
        bars.forEach((b, i) => {
          const v = data[Math.min(data.length - 1, Math.floor((i / BARS) * data.length * 0.7))] / 255
          b.style.transform = `scaleY(${Math.max(0.12, Math.min(1, v * 1.3))})`
        })
        raf = requestAnimationFrame(tick)
      }
      tick()
    } catch {
      rest()
    }
    return () => {
      cancelAnimationFrame(raf)
      void ctx?.close().catch(() => {})
      rest()
    }
  }, [stream, active, reduced])

  return (
    <div className="waveform" ref={holder} aria-hidden>
      {Array.from({ length: BARS }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  )
}
