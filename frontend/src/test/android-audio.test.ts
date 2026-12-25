import { afterEach, describe, expect, it, vi } from 'vitest'

const { pluginMocks, speechMocks } = vi.hoisted(() => ({
  pluginMocks: {
    checkMicrophonePermission: vi.fn(),
    requestMicrophonePermission: vi.fn(),
    openAppSettings: vi.fn(),
  },
  speechMocks: {
    available: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    addListener: vi.fn(),
  },
}))

vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>()
  return {
    ...actual,
    Capacitor: {
      ...actual.Capacitor,
      isNativePlatform: vi.fn(() => true),
      getPlatform: vi.fn(() => 'android'),
    },
    registerPlugin: vi.fn((name: string) => (name === 'AudioPermissions' ? pluginMocks : {})),
  }
})

vi.mock('@capacitor-community/speech-recognition', () => ({
  SpeechRecognition: speechMocks,
}))

import * as config from '../config'
import { checkMicrophonePermission, ensureMicrophonePermission, openAppSettings } from '../platform/audioPermissions'
import { classifyNativeSpeechError, createNativeRecognizer, isNativeSpeechAvailable } from '../features/speaking/speech'

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('Android runtime microphone permissions', () => {
  it('requests runtime permission only when ensureMicrophonePermission is called', async () => {
    vi.spyOn(config, 'isNativePlatform').mockReturnValue(true)
    pluginMocks.checkMicrophonePermission.mockResolvedValue({ state: 'prompt' })
    pluginMocks.requestMicrophonePermission.mockResolvedValue({ state: 'granted' })

    expect(await checkMicrophonePermission()).toBe('prompt')
    expect(pluginMocks.requestMicrophonePermission).not.toHaveBeenCalled()

    expect(await ensureMicrophonePermission()).toBe('granted')
    expect(pluginMocks.requestMicrophonePermission).toHaveBeenCalledTimes(1)
  })

  it('does not re-trigger OS dialog when permanently denied and opens App Settings on request', async () => {
    vi.spyOn(config, 'isNativePlatform').mockReturnValue(true)
    pluginMocks.checkMicrophonePermission.mockResolvedValue({ state: 'permanently-denied' })
    pluginMocks.openAppSettings.mockResolvedValue({ opened: true })

    expect(await ensureMicrophonePermission()).toBe('permanently-denied')
    expect(pluginMocks.requestMicrophonePermission).not.toHaveBeenCalled()
    expect(await openAppSettings()).toBe(true)
    expect(pluginMocks.openAppSettings).toHaveBeenCalledTimes(1)
  })
})

describe('Android native SpeechRecognition adapter', () => {
  it('waits for final recognition result after listeningState stopped using partialResults: false', async () => {
    vi.spyOn(config, 'isNativePlatform').mockReturnValue(true)
    speechMocks.available.mockResolvedValue({ available: true })
    expect(await isNativeSpeechAvailable()).toBe(true)

    const stateRemove = vi.fn().mockResolvedValue(undefined)
    let emitState: ((d: { status: string }) => void) | undefined
    let resolveStart!: (value: { matches: string[] }) => void

    speechMocks.addListener.mockImplementation(async (event: string, cb: (d: { status: string }) => void) => {
      if (event === 'listeningState') emitState = cb
      return { remove: stateRemove }
    })
    speechMocks.start.mockImplementation(
      () =>
        new Promise<{ matches: string[] }>((resolve) => {
          resolveStart = resolve
        }),
    )
    speechMocks.stop.mockResolvedValue(undefined)

    const onResult = vi.fn()
    const onEnd = vi.fn()
    const onError = vi.fn()
    const rec = createNativeRecognizer('de', { onResult, onEnd, onError })
    rec.start()

    await vi.waitFor(() => expect(speechMocks.start).toHaveBeenCalledTimes(1))
    expect(speechMocks.start).toHaveBeenCalledWith({
      language: 'de-DE',
      maxResults: 3,
      partialResults: false,
      popup: false,
    })

    // Android onEndOfSpeech emits listeningState: 'stopped' before onResults delivers matches.
    emitState?.({ status: 'stopped' })
    expect(onEnd).not.toHaveBeenCalled()
    expect(stateRemove).not.toHaveBeenCalled()

    resolveStart({ matches: ['Hallo Welt'] })

    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith('Hallo Welt', true))
    expect(stateRemove).toHaveBeenCalledTimes(1)
    expect(onEnd).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it('classifies silence/retryable phrases and preserves permission, network, unsupported, and mic errors', async () => {
    expect(classifyNativeSpeechError(new Error("Didn't understand, please try again."))).toBe('silence')
    expect(classifyNativeSpeechError({ message: 'No speech input' })).toBe('silence')
    expect(classifyNativeSpeechError(new Error('No match'))).toBe('silence')
    expect(classifyNativeSpeechError(new Error('Insufficient permissions'))).toBe('denied')
    expect(classifyNativeSpeechError(new Error('Missing permission'))).toBe('denied')
    expect(classifyNativeSpeechError(new Error('Network timeout'))).toBe('network')
    expect(classifyNativeSpeechError(new Error('error from server'))).toBe('network')
    expect(classifyNativeSpeechError(new Error('Language not supported'))).toBe('unsupported')
    expect(classifyNativeSpeechError(new Error('Audio recording error'))).toBe('missing')
    expect(classifyNativeSpeechError(new Error('RecognitionService busy'))).toBe('missing')
    expect(classifyNativeSpeechError(new Error('Client side error'))).toBe('other')

    const stateRemove = vi.fn().mockResolvedValue(undefined)
    speechMocks.addListener.mockResolvedValue({ remove: stateRemove })
    speechMocks.start.mockRejectedValueOnce(new Error("Didn't understand, please try again."))

    const onResult = vi.fn()
    const onEnd = vi.fn()
    const onError = vi.fn()
    const rec = createNativeRecognizer('en', { onResult, onEnd, onError })
    rec.start()

    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('silence'))
    expect(stateRemove).toHaveBeenCalledTimes(1)
    expect(onResult).not.toHaveBeenCalled()
    expect(onEnd).not.toHaveBeenCalled()
  })

  it('ignores late results or errors after abort and cleans up listeners', async () => {
    const stateRemove = vi.fn().mockResolvedValue(undefined)
    let resolveStart!: (value: { matches: string[] }) => void

    speechMocks.addListener.mockResolvedValue({ remove: stateRemove })
    speechMocks.start.mockImplementation(
      () =>
        new Promise<{ matches: string[] }>((resolve) => {
          resolveStart = resolve
        }),
    )
    speechMocks.stop.mockResolvedValue(undefined)

    const onResult = vi.fn()
    const onEnd = vi.fn()
    const onError = vi.fn()
    const rec = createNativeRecognizer('fr', { onResult, onEnd, onError })
    rec.start()

    await vi.waitFor(() => expect(speechMocks.start).toHaveBeenCalledTimes(1))
    rec.abort()

    expect(speechMocks.stop).toHaveBeenCalledTimes(1)
    expect(stateRemove).toHaveBeenCalledTimes(1)

    resolveStart({ matches: ['Bonjour'] })
    await Promise.resolve()
    await Promise.resolve()

    expect(onResult).not.toHaveBeenCalled()
    expect(onEnd).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it('prevents overlapping sessions and ignores stale transcripts when restarted', async () => {
    const firstRemove = vi.fn().mockResolvedValue(undefined)
    const secondRemove = vi.fn().mockResolvedValue(undefined)
    let resolveFirst!: (value: { matches: string[] }) => void
    let resolveSecond!: (value: { matches: string[] }) => void

    speechMocks.addListener
      .mockResolvedValueOnce({ remove: firstRemove })
      .mockResolvedValueOnce({ remove: secondRemove })
    speechMocks.start
      .mockImplementationOnce(
        () =>
          new Promise<{ matches: string[] }>((resolve) => {
            resolveFirst = resolve
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<{ matches: string[] }>((resolve) => {
            resolveSecond = resolve
          }),
      )
    speechMocks.stop.mockResolvedValue(undefined)

    const onResult = vi.fn()
    const onEnd = vi.fn()
    const onError = vi.fn()
    const rec = createNativeRecognizer('es', { onResult, onEnd, onError })

    rec.start()
    await vi.waitFor(() => expect(speechMocks.start).toHaveBeenCalledTimes(1))

    rec.start()
    await vi.waitFor(() => expect(speechMocks.start).toHaveBeenCalledTimes(2))
    expect(firstRemove).toHaveBeenCalledTimes(1)
    expect(speechMocks.stop).toHaveBeenCalledTimes(1)

    // Stale first session settles after restart — must be ignored.
    resolveFirst({ matches: ['Hola antiguo'] })
    await Promise.resolve()
    expect(onResult).not.toHaveBeenCalled()

    // Active second session delivers final transcript cleanly.
    resolveSecond({ matches: ['Buenos dias'] })
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith('Buenos dias', true))
    expect(onResult).toHaveBeenCalledTimes(1)
    expect(secondRemove).toHaveBeenCalledTimes(1)
    expect(onEnd).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it('waits for delayed final results after stop and settles cleanly if native start hangs', async () => {
    const stateRemove = vi.fn().mockResolvedValue(undefined)
    speechMocks.addListener.mockResolvedValue({ remove: stateRemove })
    speechMocks.start.mockImplementation(() => new Promise(() => {}))
    speechMocks.stop.mockResolvedValue(undefined)

    const onResult = vi.fn()
    const onEnd = vi.fn()
    const onError = vi.fn()
    const rec = createNativeRecognizer('ja', { onResult, onEnd, onError })
    rec.start()

    await vi.waitFor(() => expect(speechMocks.start).toHaveBeenCalledTimes(1))
    vi.useFakeTimers()
    rec.stop()
    expect(speechMocks.stop).toHaveBeenCalledTimes(1)
    expect(onEnd).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(3000)
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(stateRemove).toHaveBeenCalledTimes(1)
    expect(onError).not.toHaveBeenCalled()
  })
})
