/** Reading what the learner selected on a LingoTrack page, and deciding where the "Ask Lumo AI" button goes. Pure DOM helpers, no network. */

export const MAX_SELECTION = 1000
const BUTTON_GAP = 8
const EDGE = 8

export interface CapturedSelection {
  text: string
  /** Where the selection ends, in viewport coordinates (the button sits just below it). */
  rect: { top: number; bottom: number; left: number; right: number }
  /** The language code on the closest element that declares one (lang="de"), when there is one. */
  lang: string | null
  /** The block of text around the selection, for context. */
  nearby: string
}

/** Text the assistant must never be offered for: form controls, editable regions, the assistant itself and anything marked off-limits. */
const BLOCKED = 'input, textarea, select, option, [contenteditable=""], [contenteditable="true"], [data-lumo-ignore], [role="textbox"], [role="combobox"]'
const ELIGIBLE_ROOT = '[data-lumo-scope]'

const elementOf = (node: Node | null): Element | null => (node instanceof Element ? node : node?.parentElement ?? null)

export function isEligible(node: Node | null): boolean {
  const el = elementOf(node)
  if (!el) return false
  if (el.closest(BLOCKED)) return false
  return el.closest(ELIGIBLE_ROOT) !== null
}

const LANG_PATTERN = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$/

function langOf(node: Node | null): string | null {
  const holder = elementOf(node)?.closest('[lang]')
  if (!holder || holder === document.documentElement) return null // <html lang> is the interface language, not the text's
  const value = holder.getAttribute('lang')?.trim() ?? ''
  return LANG_PATTERN.test(value) ? value : null
}

function nearbyText(node: Node | null): string {
  let el = elementOf(node)
  while (el && el.tagName !== 'BODY') {
    if (/^(P|LI|TD|TH|H[1-6]|BLOCKQUOTE|FIGCAPTION|DD|DT|ARTICLE|SECTION)$/.test(el.tagName)) break
    el = el.parentElement
  }
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 600)
}

/** The current selection, if it is non-empty, inside eligible content and not in a form control or editable region. Otherwise null. */
export function captureSelection(): CapturedSelection | null {
  const sel = typeof window !== 'undefined' ? window.getSelection() : null
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null
  const text = sel.toString().replace(/\s+/g, ' ').trim()
  if (!text) return null
  const range = sel.getRangeAt(0)
  // both ends must be eligible: a drag that starts in a lesson and ends in a text box is not offered
  if (!isEligible(range.startContainer) || !isEligible(range.endContainer) || !isEligible(range.commonAncestorContainer)) return null
  const rects = range.getClientRects()
  const box = rects.length > 0 ? rects[rects.length - 1] : range.getBoundingClientRect()
  if (!box || (box.width === 0 && box.height === 0 && rects.length === 0)) return null
  return {
    text: text.slice(0, MAX_SELECTION),
    rect: { top: box.top, bottom: box.bottom, left: box.left, right: box.right },
    lang: langOf(range.commonAncestorContainer),
    nearby: nearbyText(range.commonAncestorContainer),
  }
}

/**
 * Where to put the floating button: just under the end of the selection, kept fully inside the viewport. If there is no room below
 * it goes above the selection instead. Coordinates are for `position: fixed`.
 */
export function placeButton(
  rect: CapturedSelection['rect'],
  viewport: { width: number; height: number },
  size: { width: number; height: number },
  insets?: { top?: number; bottom?: number; left?: number; right?: number },
): { top: number; left: number } {
  const topEdge = insets?.top ?? EDGE
  const bottomEdge = insets?.bottom ?? EDGE
  const leftEdge = insets?.left ?? EDGE
  const rightEdge = insets?.right ?? EDGE
  const minTop = topEdge
  const maxTop = Math.max(minTop, viewport.height - size.height - bottomEdge)
  const roomBelow = viewport.height - rect.bottom - BUTTON_GAP - bottomEdge
  const top = roomBelow >= size.height ? rect.bottom + BUTTON_GAP : Math.max(minTop, rect.top - BUTTON_GAP - size.height)
  const wanted = rect.right - size.width
  const left = Math.min(Math.max(leftEdge, wanted), Math.max(leftEdge, viewport.width - size.width - rightEdge))
  return { top: Math.min(Math.max(minTop, top), maxTop), left }
}

/** Which kind of page the selection is on, from the route. The server only receives this label, never the URL. */
export type PageKind = 'lesson' | 'vocabulary' | 'revision' | 'practice' | 'speaking' | 'history' | 'other'

export function pageKind(pathname: string): PageKind {
  if (pathname.startsWith('/app/learn')) return 'lesson'
  if (pathname.startsWith('/app/vocabulary')) return 'vocabulary'
  if (pathname.startsWith('/app/revision')) return 'revision'
  if (pathname.startsWith('/app/practice')) return 'practice'
  if (pathname.startsWith('/app/speaking')) return 'speaking'
  if (pathname.startsWith('/app/history')) return 'history'
  return 'other'
}
