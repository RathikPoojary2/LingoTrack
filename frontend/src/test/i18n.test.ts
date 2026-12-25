import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { EN, format, FRONTEND_LOCALES, I18nProvider, useI18n } from '../i18n/i18n'
import { en } from '../i18n/locales/en'
import { hi } from '../i18n/locales/hi'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function Probe({ msgKey }: { msgKey: keyof typeof en }) {
  const { t, language, complete, status } = useI18n()
  return createElement(
    'div',
    null,
    createElement('span', { 'data-testid': 'lang' }, language),
    createElement('span', { 'data-testid': 'complete' }, String(complete)),
    createElement('span', { 'data-testid': 'status' }, status),
    createElement('span', { 'data-testid': 'text' }, t(msgKey, { n: 1 })),
  )
}

describe('i18n catalog & provider', () => {
  it('keeps complete English and Hindi catalogs with matching keys and placeholders', () => {
    expect(FRONTEND_LOCALES).toEqual(['en', 'hi'])
    const enKeys = Object.keys(en).sort()
    const hiKeys = Object.keys(hi).sort()
    expect(hiKeys).toEqual(enKeys)
    expect(EN).toBe(en)
  })

  it('substitutes variables and applies English singular/plural rules only when requested', () => {
    expect(format('Practice {n} word(s) in {lang}', { n: 1, lang: 'German' }, true)).toBe('Practice 1 word in German')
    expect(format('Practice {n} word(s) in {lang}', { n: 3, lang: 'German' }, true)).toBe('Practice 3 words in German')
    expect(format('{missing} {n}', { n: 2 }, false)).toBe('{missing} 2')
  })

  it('loads bundled English/Hindi synchronously and fetches overlay translations with fallback', async () => {
    const fetchSpy = vi.fn(async () =>
      new Response(
        JSON.stringify({
          language: 'kn',
          version: 'v1',
          status: 'partial',
          translations: { 'nav.dashboard': 'ಡ್ಯಾಶ್‌ಬೋರ್ಡ್' },
          fallback_keys: [],
        }),
        { status: 200 },
      ),
    )
    vi.stubGlobal('fetch', fetchSpy)

    const { rerender } = render(
      createElement(I18nProvider, { language: 'hi', children: createElement(Probe, { msgKey: 'nav.dashboard' }) }),
    )
    expect(screen.getByTestId('complete')).toHaveTextContent('true')
    expect(screen.getByTestId('text')).toHaveTextContent(hi['nav.dashboard'])
    expect(fetchSpy).not.toHaveBeenCalled()

    rerender(
      createElement(I18nProvider, { language: 'kn', children: createElement(Probe, { msgKey: 'nav.dashboard' }) }),
    )
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'))
    expect(screen.getByTestId('complete')).toHaveTextContent('false')
    expect(screen.getByTestId('text')).toHaveTextContent('ಡ್ಯಾಶ್‌ಬೋರ್ಡ್')
    expect(JSON.parse(localStorage.getItem('lingotrack.i18n.kn')!)).toMatchObject({ version: 'v1' })
  })
})
