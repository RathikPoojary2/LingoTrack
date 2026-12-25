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
import { createNativeRecognizer, isNativeSpeechAvailable } from '../features/speaking/speech'

afterEach(() => {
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
  it('reports device speech recognition availability and emits results from native listener', async () => {
    vi.spyOn(config, 'isNativePlatform').mockReturnValue(true)
    speechMocks.available.mockResolvedValue({ available: true })
    expect(await isNativeSpeechAvailable()).toBe(true)

    const partialRemove = vi.fn().mockResolvedValue(undefined)
    const stateRemove = vi.fn().mockResolvedValue(undefined)
    let emitPartial: ((d: { matches: string[] }) => void) | undefined

    speechMocks.addListener.mockImplementation(async (event: string, cb: (d: { matches: string[] }) => void) => {
      if (event === 'partialResults') {
        emitPartial = cb
        return { remove: partialRemove }
      }
      return { remove: stateRemove }
    })
    speechMocks.start.mockImplementation(async () => {
      emitPartial?.({ matches: ['Hallo'] })
      return { matches: ['Hallo Welt'] }
    })
    speechMocks.stop.mockResolvedValue(undefined)

    const onResult = vi.fn()
    const onEnd = vi.fn()
    const onError = vi.fn()
    const rec = createNativeRecognizer('de', { onResult, onEnd, onError })
    rec.start()

    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith('Hallo Welt', true))
    expect(speechMocks.start).toHaveBeenCalledWith({
      language: 'de-DE',
      maxResults: 3,
      partialResults: true,
      popup: false,
    })
    expect(partialRemove).toHaveBeenCalled()
    expect(stateRemove).toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })
})
