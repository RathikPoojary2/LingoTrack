import { registerPlugin } from '@capacitor/core'
import { isNativePlatform } from '../config'

export type MicPermissionState = 'granted' | 'prompt' | 'denied' | 'permanently-denied'

interface AudioPermissionsPlugin {
  checkMicrophonePermission(): Promise<{ state: MicPermissionState }>
  requestMicrophonePermission(): Promise<{ state: MicPermissionState }>
  openAppSettings(): Promise<{ opened: boolean }>
}

const AudioPermissions = registerPlugin<AudioPermissionsPlugin>('AudioPermissions')

/** Check current microphone permission without prompting the user. */
export async function checkMicrophonePermission(): Promise<MicPermissionState> {
  if (!isNativePlatform()) {
    try {
      if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
        const res = await navigator.permissions.query({ name: 'microphone' as PermissionName })
        if (res.state === 'granted') return 'granted'
        if (res.state === 'denied') return 'permanently-denied'
      }
    } catch {
      /* Permissions API unavailable or unsupported for microphone */
    }
    return 'prompt'
  }
  try {
    const res = await AudioPermissions.checkMicrophonePermission()
    return res.state
  } catch {
    return 'prompt'
  }
}

/**
 * Ensure Android runtime RECORD_AUDIO permission is granted. Call ONLY after an explicit user action
 * to start a speaking session or voice drill, never at app startup.
 */
export async function ensureMicrophonePermission(): Promise<MicPermissionState> {
  if (!isNativePlatform()) return 'granted'
  const current = await checkMicrophonePermission()
  if (current === 'granted' || current === 'permanently-denied') return current
  try {
    const res = await AudioPermissions.requestMicrophonePermission()
    return res.state
  } catch {
    return 'denied'
  }
}

/** Open the Android App Info Settings screen so users can re-enable a permanently denied microphone permission. */
export async function openAppSettings(): Promise<boolean> {
  if (!isNativePlatform()) return false
  try {
    const res = await AudioPermissions.openAppSettings()
    return !!res.opened
  } catch {
    return false
  }
}

/** Create an AudioContext requesting `targetSampleRate`, falling back to device hardware sample rate if rejected. */
export function createAudioContextCompat(targetSampleRate?: number): AudioContext {
  const AC =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AC) {
    throw new Error('AudioContext is not supported on this device')
  }
  if (!targetSampleRate) return new AC()
  try {
    return new AC({ sampleRate: targetSampleRate })
  } catch {
    return new AC()
  }
}

/** Resume a suspended AudioContext cleanly (Android WebView frequently creates contexts in suspended state). */
export async function resumeAudioContext(ctx: AudioContext | null): Promise<void> {
  if (!ctx || ctx.state !== 'suspended') return
  try {
    await ctx.resume()
  } catch {
    /* ignore resume refusal if outside user gesture */
  }
}

/** Linear PCM resampler when Android audio hardware forces a non-16kHz input rate (e.g. 44100/48000 Hz). */
export function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (!fromRate || fromRate === toRate || input.length === 0) return input
  const ratio = fromRate / toRate
  const outLength = Math.max(1, Math.round(input.length / ratio))
  const out = new Float32Array(outLength)
  for (let i = 0; i < outLength; i++) {
    const srcIndex = i * ratio
    const lo = Math.floor(srcIndex)
    const hi = Math.min(input.length - 1, lo + 1)
    const frac = srcIndex - lo
    out[i] = input[lo] * (1 - frac) + input[hi] * frac
  }
  return out
}
