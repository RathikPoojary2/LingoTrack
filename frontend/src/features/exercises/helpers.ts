import { useCallback } from 'react'
import { Capacitor } from '@capacitor/core'
import type { AnswerPayload, QuestionOut } from '../../api/types'
import { resolveBackendAssetUrl } from '../../config'

export const BLANK = '___'

const BUNDLED_PUBLIC_PREFIXES = ['/assets/', '/speaking/', '/email/', '/favicon.']

export function blankCount(prompt: string): number {
  return prompt.split(BLANK).length - 1
}

/**
 * Media references are opaque strings. Bundled frontend assets stay local on Capacitor Android,
 * while root-relative backend media paths resolve against the configured backend origin.
 */
export function mediaUrl(ref: string | null | undefined): string | null {
  if (!ref) return null
  if (/^(https?:)?\/\//i.test(ref)) return ref
  if (!ref.startsWith('/')) return null
  if (Capacitor.isNativePlatform()) {
    if (BUNDLED_PUBLIC_PREFIXES.some((prefix) => ref.startsWith(prefix))) return ref
    return resolveBackendAssetUrl(ref, { native: true })
  }
  return ref
}

/** True once the learner has given a complete answer that can be submitted (the server still does the marking). */
export function isAnswerReady(question: QuestionOut, answer: AnswerPayload | null): boolean {
  if (!answer) return false
  switch (question.type) {
    case 'multiple_choice':
    case 'image_selection':
    case 'listening':
      return !!answer.option_id
    case 'drag_drop':
    case 'sentence_ordering':
      return (answer.option_ids?.length ?? 0) > 0
    case 'fill_blank':
      return (answer.option_ids?.length ?? 0) === blankCount(question.prompt)
    case 'matching': {
      const lefts = question.options.filter((o) => o.side === 'left').length
      return (answer.pairs?.length ?? 0) === lefts && lefts > 0
    }
  }
}

/** Speaks text with the device's own voice (Web Speech API). No audio files and no network. */
export function useSpeak() {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window
  const speak = useCallback(
    (text: string, lang: string) => {
      if (!supported) return
      window.speechSynthesis.cancel()
      const utter = new SpeechSynthesisUtterance(text)
      utter.lang = lang
      utter.rate = 0.9
      window.speechSynthesis.speak(utter)
    },
    [supported],
  )
  return { supported, speak }
}
