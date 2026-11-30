import { useEffect, useSyncExternalStore } from 'react'

/**
 * The character artwork: four local PNGs in public/assets/speaking/characters/, one per character id. The current files are cut from the
 * four-character image the project owner supplied (the originals are kept in frontend/design/); backend app/cli_character_art.py can generate others. The app loads an image only after proving the file exists and decodes, and until then shows the temporary
 * portrait: a file that is missing is never shown as a broken image, and no image is ever fetched from anywhere but this site.
 */
export const ART_DIR = '/assets/speaking/characters'
export const ART_FILES: Record<string, string> = {
  sherlock: 'sherlock-holmes-3d.png',
  hermione: 'hermione-granger-3d.png',
  jack: 'jack-sparrow-3d.png',
  tony: 'tony-stark-3d.png',
}
/** The supplied portraits are 5:6 (504 x 600). Taller images are cropped to this by object-fit, never stretched. */
export const ART_ASPECT = 6 / 5
export const artUrl = (avatar: string): string | null => (ART_FILES[avatar] ? `${ART_DIR}/${ART_FILES[avatar]}` : null)

export type ArtStatus = 'unknown' | 'ready' | 'missing'
const status = new Map<string, ArtStatus>()
const listeners = new Set<() => void>()
const probing = new Set<string>()
let version = 0

const emit = () => { version++; listeners.forEach((l) => l()) }

/** Checks once per character whether its image file loads. Safe to call again; it never re-requests a file it already settled. */
export function probeArt(avatar: string): void {
  const url = artUrl(avatar)
  if (!url || status.has(avatar) || probing.has(avatar) || typeof Image === 'undefined') return
  probing.add(avatar)
  const img = new Image()
  img.onload = () => { probing.delete(avatar); status.set(avatar, img.naturalWidth > 0 ? 'ready' : 'missing'); emit() }
  img.onerror = () => { probing.delete(avatar); status.set(avatar, 'missing'); emit() }
  img.src = url
}

export const artStatus = (avatar: string): ArtStatus => status.get(avatar) ?? 'unknown'

/** Re-renders when any image is settled (loaded or found missing). */
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The status of one character's artwork, probing it on first use. */
export function useArt(avatar: string): ArtStatus {
  useSyncExternalStore(subscribe, () => version)
  useEffect(() => { probeArt(avatar) }, [avatar])
  return artStatus(avatar)
}

/** True while at least one of the four images is not available, so the screen can say the artwork is still temporary. */
export function useAnyArtMissing(): boolean {
  useSyncExternalStore(subscribe, () => version)
  useEffect(() => { Object.keys(ART_FILES).forEach(probeArt) }, [])
  return Object.keys(ART_FILES).some((a) => artStatus(a) !== 'ready')
}

/** Test hook: forget what was learned about the files. */
export function resetArtForTests(): void {
  status.clear()
  probing.clear()
  emit()
}
