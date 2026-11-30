import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SpeakDrill, type DrillDeps, type DrillPhrase } from '../features/speaking/SpeakDrill'
import type { RecognizerHandlers } from '../features/speaking/speech'
import { mockApi, renderApp } from './utils'

afterEach(() => vi.unstubAllGlobals())

const phrases: DrillPhrase[] = [
  { text: 'Danke, gut!', meaning: 'Thanks, I am fine!', meaningIsFallback: false },
  { text: 'Guten Morgen', meaning: 'Good morning', meaningIsFallback: true },
]

function makeDeps(over: Partial<DrillDeps> = {}) {
  const handlers: { current: RecognizerHandlers | null } = { current: null }
  const track = { stop: vi.fn() }
  const deps: DrillDeps = {
    createRecognizer: (_lang, h) => {
      handlers.current = h
      return { start: vi.fn(), stop: vi.fn(), abort: vi.fn() }
    },
    recognitionSupported: () => true,
    speak: vi.fn(() => true),
    ttsSupported: () => true,
    getMic: vi.fn(async () => ({ getTracks: () => [track] }) as unknown as MediaStream),
    ...over,
  }
  return { deps, handlers, track }
}

const speakBtn = () => screen.getByRole('button', { name: /^speak$/i })

describe('speaking drill', () => {
  it('waits for the learner: the tutor speaks, the microphone is not requested until Speak is pressed', async () => {
    const { calls } = mockApi({})
    const { deps } = makeDeps()
    renderApp(<SpeakDrill phrases={phrases} lang="de" onDone={() => {}} deps={deps} />)
    expect(screen.getByText('Danke, gut!')).toBeInTheDocument()
    expect(screen.getByText(/Thanks, I am fine!/)).toBeInTheDocument()
    expect(deps.speak).toHaveBeenCalledWith('Danke, gut!', 'de', expect.anything())
    expect(deps.getMic).not.toHaveBeenCalled()
    await userEvent.click(speakBtn())
    expect(deps.getMic).toHaveBeenCalledTimes(1)
    expect(calls).toHaveLength(0) // practice only: nothing is sent to the backend, no XP
  })

  it('shows what was actually heard and confirms a match', async () => {
    const { deps, handlers } = makeDeps()
    renderApp(<SpeakDrill phrases={phrases} lang="de" onDone={() => {}} deps={deps} />)
    await userEvent.click(speakBtn())
    await screen.findByText(/Listening/i)
    handlers.current!.onResult('danke gut', true)
    expect(await screen.findByText(/That matches!/)).toBeInTheDocument()
    expect(screen.getByText(/"danke gut"/)).toBeInTheDocument()
    expect(screen.getByText(/Recognised by your browser/)).toBeInTheDocument()
  })

  it('gives a correction for a wrong phrase and lets the learner retry, replay or continue', async () => {
    const { deps, handlers } = makeDeps()
    renderApp(<SpeakDrill phrases={phrases} lang="de" onDone={() => {}} deps={deps} />)
    await userEvent.click(speakBtn())
    await screen.findByText(/Listening/i)
    handlers.current!.onResult('hallo welt', true)
    expect(await screen.findByText(/Not quite/)).toBeInTheDocument()
    expect(screen.getByText(/Missing or different/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /listen again/i }))
    expect(deps.speak).toHaveBeenCalledTimes(2)
    await userEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(speakBtn()).toBeInTheDocument()
  })

  it('reports silence honestly', async () => {
    const { deps, handlers } = makeDeps()
    renderApp(<SpeakDrill phrases={phrases} lang="de" onDone={() => {}} deps={deps} />)
    await userEvent.click(speakBtn())
    await screen.findByText(/Listening/i)
    handlers.current!.onError('silence')
    expect(await screen.findByText(/did not hear anything/i)).toBeInTheDocument()
  })

  it('handles a blocked microphone and a missing device', async () => {
    const denied = makeDeps({ getMic: vi.fn(async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }) }) })
    const first = renderApp(<SpeakDrill phrases={phrases} lang="de" onDone={() => {}} deps={denied.deps} />)
    await userEvent.click(speakBtn())
    expect(await screen.findByText(/microphone is blocked/i)).toBeInTheDocument()
    first.unmount()
    const missing = makeDeps({ getMic: vi.fn(async () => { throw Object.assign(new Error('x'), { name: 'NotFoundError' }) }) })
    renderApp(<SpeakDrill phrases={phrases} lang="de" onDone={() => {}} deps={missing.deps} />)
    await userEvent.click(speakBtn())
    expect(await screen.findByText(/No microphone was found/i)).toBeInTheDocument()
  })

  it('handles network failure from the recogniser and releases the microphone', async () => {
    const { deps, handlers, track } = makeDeps()
    renderApp(<SpeakDrill phrases={phrases} lang="de" onDone={() => {}} deps={deps} />)
    await userEvent.click(speakBtn())
    await screen.findByText(/Listening/i)
    handlers.current!.onError('network')
    expect(await screen.findByText(/needs an internet connection/i)).toBeInTheDocument()
    expect(track.stop).toHaveBeenCalled()
  })

  it('without speech recognition it offers an honest self-check and never claims success', async () => {
    const { deps } = makeDeps({ recognitionSupported: () => false })
    renderApp(<SpeakDrill phrases={phrases} lang="de" onDone={() => {}} deps={deps} />)
    await userEvent.click(speakBtn())
    expect(await screen.findByText(/cannot recognise speech/i)).toBeInTheDocument()
    expect(deps.getMic).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: /i said it/i }))
    expect(screen.getByText(/Self-check only/)).toBeInTheDocument()
    expect(screen.queryByText(/That matches/)).not.toBeInTheDocument()
  })

  it('goes through every phrase and then finishes; the whole drill can be skipped', async () => {
    const onDone = vi.fn()
    const { deps, handlers } = makeDeps()
    renderApp(<SpeakDrill phrases={phrases} lang="de" onDone={onDone} deps={deps} />)
    await userEvent.click(speakBtn())
    await screen.findByText(/Listening/i)
    handlers.current!.onResult('danke gut', true)
    await userEvent.click(await screen.findByRole('button', { name: /next phrase/i }))
    expect(await screen.findByText('Guten Morgen')).toBeInTheDocument()
    await userEvent.click(speakBtn())
    await waitFor(() => expect(handlers.current).not.toBeNull())
    await screen.findByText(/Listening/i)
    handlers.current!.onResult('guten morgen', true)
    await userEvent.click(await screen.findByRole('button', { name: /finish speaking/i }))
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('can be skipped', async () => {
    const onDone = vi.fn()
    renderApp(<SpeakDrill phrases={phrases} lang="de" onDone={onDone} deps={makeDeps().deps} />)
    await userEvent.click(screen.getByRole('button', { name: /skip speaking/i }))
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})
