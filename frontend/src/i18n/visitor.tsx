import { createContext, useContext } from 'react'

/**
 * The interface language chosen by a visitor who is not signed in (landing page switcher). Signed-in learners use the
 * interface language saved in their settings instead.
 */
interface VisitorLang {
  language: string
  setLanguage: (code: string) => void
}

export const VisitorLangContext = createContext<VisitorLang>({ language: 'en', setLanguage: () => {} })
export const useVisitorLanguage = () => useContext(VisitorLangContext)

const KEY = 'lingotrack.visitorLanguage'
export function readVisitorLanguage(): string {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'en' || v === 'hi') return v
    return navigator.language?.toLowerCase().startsWith('hi') ? 'hi' : 'en'
  } catch {
    return 'en'
  }
}
export function saveVisitorLanguage(code: string) {
  try {
    localStorage.setItem(KEY, code)
  } catch {
    /* storage unavailable: the choice still applies for this visit */
  }
}
