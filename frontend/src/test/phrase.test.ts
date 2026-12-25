import { describe, expect, it } from 'vitest'
import { CLOSE_AT, evaluatePhrase, levenshtein, MATCH_AT, normalize, similarity } from '../features/speaking/phrase'

describe('speaking phrase comparison', () => {
  it('normalizes case, punctuation, diacritics, and German sharp s', () => {
    expect(normalize('Hallo, Straße! — Café?')).toBe('hallo strasse cafe')
    expect(normalize('   Guten   Morgen...  ')).toBe('guten morgen')
  })

  it('computes edit distance and similarity accurately', () => {
    expect(levenshtein('', 'abc')).toBe(3)
    expect(levenshtein('kitten', 'sitting')).toBe(3)
    expect(similarity('hallo', 'hallo')).toBe(1)
    expect(similarity('', '')).toBe(1)
    expect(similarity('hallo', 'welt')).toBeLessThan(0.5)
  })

  it('evaluates silence, exact/folded match, close match, and missing words cleanly', () => {
    expect(evaluatePhrase('Einen Kaffee bitte.', '   ')).toEqual({ verdict: 'silence', percent: 0, missing: [] })

    const matched = evaluatePhrase('Guten Morgen, Anna!', 'guten morgen anna')
    expect(matched.verdict).toBe('match')
    expect(matched.percent).toBeGreaterThanOrEqual(MATCH_AT * 100)
    expect(matched.missing).toEqual([])

    const close = evaluatePhrase('Ich möchte einen Kaffee', 'ich mochte kaffee')
    expect(close.verdict).toBe('close')
    expect(close.percent).toBeGreaterThanOrEqual(CLOSE_AT * 100)
    expect(close.missing).toContain('einen')

    const diff = evaluatePhrase('Wo ist der Bahnhof', 'danke sehr')
    expect(diff.verdict).toBe('different')
    expect(diff.missing.length).toBeGreaterThan(0)
  })
})
